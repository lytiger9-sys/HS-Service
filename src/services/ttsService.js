import { execFile } from "node:child_process";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  AudioPlayerStatus,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  getVoiceConnection,
  joinVoiceChannel
} from "@discordjs/voice";
import ffmpegPath from "ffmpeg-static";

const execFileAsync = promisify(execFile);
const activeSessions = new Map();
const speakingGuilds = new Set();
const localVoiceGuilds = new Set();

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
  async function stopForMusic(guildId) {
    const session = activeSessions.get(String(guildId));
    if (session) {
      session.player.stop(true);
      session.connection.destroy();
      activeSessions.delete(String(guildId));
    }
    const registered = getVoiceConnection(String(guildId));
    if (registered) registered.destroy();
    speakingGuilds.delete(String(guildId));
    localVoiceGuilds.delete(String(guildId));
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
    console.log(`[tts] requested guild=${interaction.guildId} channel=${interaction.member?.voice?.channelId || "none"}`);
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
    console.log(`[tts] synthesized guild=${interaction.guildId} bytes=${audio.length}`);
    const musicSnapshot = await context.services.music?.suspendForTts?.(interaction.guildId);
    console.log(`[tts] music suspended guild=${interaction.guildId} active=${Boolean(musicSnapshot)}`);
    if (musicSnapshot) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      console.log(`[tts] voice handoff settled guild=${interaction.guildId}`);
    }
    let session = activeSessions.get(interaction.guildId);
    const registered = getVoiceConnection(String(interaction.guildId));
    if (registered && registered !== session?.connection) {
      registered.destroy();
      session = null;
    }
    const existingStatus = session?.connection?.state?.status;
    if (session && existingStatus !== VoiceConnectionStatus.Ready) {
      session.connection.destroy();
      activeSessions.delete(interaction.guildId);
      session = null;
    }
    if (!session) {
      localVoiceGuilds.add(interaction.guildId);
      const connection = joinVoiceChannel({
        channelId: channel.id,
        guildId: interaction.guildId,
        adapterCreator: channel.guild.voiceAdapterCreator,
        selfDeaf: true
      });
      session = { connection, player: createAudioPlayer() };
      activeSessions.set(interaction.guildId, session);
      connection.on("stateChange", (oldState, newState) => {
        console.log(`[tts] connection state guild=${interaction.guildId} ${oldState.status}->${newState.status}`);
      });
      connection.on("stateChange", (_, state) => {
        if (state.status === VoiceConnectionStatus.Destroyed) activeSessions.delete(interaction.guildId);
      });
    }

    const { connection, player } = session;
    speakingGuilds.add(interaction.guildId);

    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 60000);
      console.log(`[tts] voice ready guild=${interaction.guildId} channel=${channel.id}`);
      player.play(createAudioResource(Readable.from([audio])));
      connection.subscribe(player);
      await entersState(player, AudioPlayerStatus.Playing, 10000);
      await entersState(player, AudioPlayerStatus.Idle, 120000);
      console.log(`[tts] playback finished guild=${interaction.guildId}`);
    } catch (error) {
      console.error(`[tts] playback failed guild=${interaction.guildId}:`, error.stack || error);
      session.connection.destroy();
      activeSessions.delete(interaction.guildId);
      throw error;
    } finally {
      player.stop(true);
      speakingGuilds.delete(interaction.guildId);
      if (musicSnapshot) {
        const ttsSession = activeSessions.get(interaction.guildId);
        ttsSession?.connection.destroy();
        activeSessions.delete(interaction.guildId);
        localVoiceGuilds.delete(interaction.guildId);
        await context.services.music?.resumeAfterTts?.(interaction.guildId, musicSnapshot).catch((error) => {
          console.error(`[tts] music restore failed for ${interaction.guildId}:`, error.message || error);
        });
        console.log(`[tts] music restore requested guild=${interaction.guildId}`);
      }
    }
  }

  function isUsingLocalVoice(guildId) {
    return localVoiceGuilds.has(String(guildId));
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

  return { speak, autocomplete, isUsingLocalVoice, stopForMusic };
}
