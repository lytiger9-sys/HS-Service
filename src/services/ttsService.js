import {
  AudioPlayerStatus,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel
} from "@discordjs/voice";
import ffmpegPath from "ffmpeg-static";

const activeSessions = new Map();

if (ffmpegPath && !process.env.FFMPEG_PATH) {
  process.env.FFMPEG_PATH = ffmpegPath;
}

function normalizedText(value) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, 500);
}

export function createTtsService(context) {
  async function synthesize(text, options = {}) {
    const endpoint = String(context.config.meloTtsUrl || "").replace(/\/+$/, "");
    if (!endpoint) throw new Error("Melo TTS API 주소가 설정되지 않았습니다.");

    const headers = { "Content-Type": "application/json" };
    if (context.config.meloTtsApiKey) headers["X-API-Key"] = context.config.meloTtsApiKey;
    const response = await fetch(`${endpoint}/tts/generate`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        text,
        language: options.language || context.config.meloTtsLanguage || "KR",
        ...((options.speaker || context.config.meloTtsSpeaker) ? { speaker_id: options.speaker || context.config.meloTtsSpeaker } : {}),
        format: "mp3"
      }),
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Melo TTS 요청에 실패했습니다. (${response.status})${detail ? ` ${detail.slice(0, 160)}` : ""}`);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  async function speak(interaction, text, options = {}) {
    const channel = interaction.member?.voice?.channel;
    if (!channel) throw new Error("먼저 음성 채널에 들어가 주세요.");
    if (!channel.joinable) throw new Error("봇이 해당 음성 채널에 들어갈 권한이 없습니다.");
    if (activeSessions.has(interaction.guildId)) throw new Error("현재 다른 TTS를 재생 중입니다. 잠시 후 다시 시도해 주세요.");

    const normalized = normalizedText(text);
    if (!normalized) throw new Error("읽을 내용을 입력해 주세요.");
    const audio = await synthesize(normalized, options);
    const connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: interaction.guildId,
      adapterCreator: channel.guild.voiceAdapterCreator,
      selfDeaf: true
    });
    const player = createAudioPlayer();
    const session = { connection, player };
    activeSessions.set(interaction.guildId, session);

    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 15000);
      const resource = createAudioResource(audio);
      player.play(resource);
      connection.subscribe(player);
      await entersState(player, AudioPlayerStatus.Playing, 10000);
      await entersState(player, AudioPlayerStatus.Idle, 120000);
    } finally {
      player.stop(true);
      connection.destroy();
      activeSessions.delete(interaction.guildId);
    }
  }

  async function autocomplete(interaction) {
    const endpoint = String(context.config.meloTtsUrl || "").replace(/\/+$/, "");
    if (!endpoint) return interaction.respond([]);
    const language = interaction.options.getString("언어") || context.config.meloTtsLanguage || "KR";
    const focused = String(interaction.options.getFocused() || "").toLowerCase();
    try {
      const response = await fetch(`${endpoint}/tts/voices?language=${encodeURIComponent(language)}`, {
        headers: context.config.meloTtsApiKey ? { "X-API-Key": context.config.meloTtsApiKey } : {},
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) return interaction.respond([]);
      const payload = await response.json();
      const entries = Array.isArray(payload) ? payload : payload.voices || payload.speakers || [];
      const choices = entries.map((entry) => {
        if (typeof entry === "string") return { name: entry, value: entry };
        const value = entry.id || entry.name || entry.speaker_id || entry.speaker || "";
        return value ? { name: String(entry.name || value).slice(0, 100), value: String(value).slice(0, 100) } : null;
      }).filter(Boolean).filter((entry) => !focused || entry.name.toLowerCase().includes(focused) || entry.value.toLowerCase().includes(focused));
      return interaction.respond(choices.slice(0, 25));
    } catch {
      return interaction.respond([]);
    }
  }

  return { speak, autocomplete };
}
