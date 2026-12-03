import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  AudioPlayerStatus,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel
} from "@discordjs/voice";
import ffmpegPath from "ffmpeg-static";

const execFileAsync = promisify(execFile);
const activeSessions = new Map();
const speakingGuilds = new Set();
const audioFiles = new Map();

if (ffmpegPath && !process.env.FFMPEG_PATH) process.env.FFMPEG_PATH = ffmpegPath;

function normalizedText(value) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, 500);
}

function scriptPath() {
  return fileURLToPath(new URL("../../scripts/edge_tts_runner.py", import.meta.url));
}

async function runEdgeTts(args, options = {}) {
  const executable = process.platform === "win32" ? "python" : "python3";
  return execFileAsync(executable, [scriptPath(), ...args], {
    maxBuffer: options.maxBuffer || 8 * 1024 * 1024,
    encoding: options.encoding || "buffer"
  });
}

export function createTtsService(context) {
  function registerAudio(audio) {
    const token = randomUUID();
    audioFiles.set(token, audio);
    setTimeout(() => audioFiles.delete(token), 120000).unref?.();
    return token;
  }

  function getAudio(token) {
    return audioFiles.get(String(token)) || null;
  }

  async function synthesize(text, options = {}) {
    const language = options.language || "KR";
    const defaultVoices = {
      KR: "ko-KR-SunHiNeural",
      EN: "en-US-AriaNeural",
      JP: "ja-JP-NanamiNeural",
      ZH: "zh-CN-XiaoxiaoNeural",
      ES: "es-ES-ElviraNeural",
      FR: "fr-FR-DeniseNeural"
    };
    const voice = options.speaker || defaultVoices[language] || context.config.edgeTtsVoice || defaultVoices.KR;
    const result = await runEdgeTts(["synthesize", "--text", text, "--voice", voice], { maxBuffer: 32 * 1024 * 1024, encoding: "utf8" });
    return Buffer.from(String(result.stdout).trim(), "hex");
  }

  async function speak(interaction, text, options = {}) {
    const channel = interaction.member?.voice?.channel;
    if (!channel) throw new Error("먼저 음성 채널에 들어가 주세요.");
    if (!channel.joinable) throw new Error("봇이 해당 음성 채널에 들어갈 권한이 없습니다.");
    if (speakingGuilds.has(interaction.guildId)) {
      const existing = activeSessions.get(interaction.guildId);
      const status = existing?.player?.state?.status;
      if (!existing || status === AudioPlayerStatus.Idle) {
        speakingGuilds.delete(interaction.guildId);
      } else {
        throw new Error("현재 다른 TTS를 재생 중입니다. 잠시 후 다시 시도해 주세요.");
      }
    }

    const normalized = normalizedText(text);
    if (!normalized) throw new Error("읽을 내용을 입력해 주세요.");
    const audio = await synthesize(normalized, options);
    const token = registerAudio(audio);
    const baseUrl = String(context.config.ttsAudioBaseUrl || `http://127.0.0.1:${context.config.webPort}`).replace(/\/+$/, "");
    const audioUrl = `${baseUrl}/internal/tts/${token}.mp3`;
    const playedThroughMusic = await context.services.music?.playTts?.(interaction.guildId, audioUrl);
    if (playedThroughMusic) return;
    let session = activeSessions.get(interaction.guildId);
    if (!session || session.connection.state.status === VoiceConnectionStatus.Destroyed) {
      const connection = joinVoiceChannel({
        channelId: channel.id,
        guildId: interaction.guildId,
        adapterCreator: channel.guild.voiceAdapterCreator,
        selfDeaf: true
      });
      session = { connection, player: createAudioPlayer() };
      activeSessions.set(interaction.guildId, session);
      connection.on("stateChange", (_, state) => {
        if (state.status === VoiceConnectionStatus.Destroyed) activeSessions.delete(interaction.guildId);
      });
    }

    const { connection, player } = session;
    speakingGuilds.add(interaction.guildId);

    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 15000);
      player.play(createAudioResource(Readable.from([audio])));
      connection.subscribe(player);
      await entersState(player, AudioPlayerStatus.Playing, 10000);
      await entersState(player, AudioPlayerStatus.Idle, 120000);
    } finally {
      player.stop(true);
      speakingGuilds.delete(interaction.guildId);
    }
  }

  async function autocomplete(interaction) {
    const language = interaction.options.getString("언어") || "KR";
    const localePrefixes = { KR: "ko-", EN: "en-", JP: "ja-", ZH: "zh-", ES: "es-", FR: "fr-" };
    const focused = String(interaction.options.getFocused() || "").toLowerCase();
    try {
      const result = await runEdgeTts(["voices"], { maxBuffer: 4 * 1024 * 1024, encoding: "utf8" });
      const voices = JSON.parse(result.stdout);
      const choices = voices
        .filter((voice) => voice.Locale?.toLowerCase().startsWith(localePrefixes[language] || ""))
        .map((voice) => ({
          name: `${voice.ShortName} (${voice.Gender || ""})`.slice(0, 100),
          value: voice.ShortName
        }))
        .filter((choice) => !focused || choice.name.toLowerCase().includes(focused) || choice.value.toLowerCase().includes(focused));
      return interaction.respond(choices.slice(0, 25));
    } catch {
      return interaction.respond([]);
    }
  }

  return { speak, autocomplete, getAudio };
}
