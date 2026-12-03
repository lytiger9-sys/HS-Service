import { LavalinkManager } from "lavalink-client";
import { buildMusicPanelPayload, buildMusicQueuePayload } from "./musicPanelService.js";

export function createMusicService(context) {
  let manager = null;
  const panelChannels = new Set();
  const queueMessages = new Map();
  const failedTrackIds = new Set();

  function withTimeout(promise, message, timeoutMs = 20_000) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  async function waitForLavalink(timeoutMs = 180_000) {
    const startedAt = Date.now();
    const endpoint = `${context.config.lavalinkSecure ? "https" : "http"}://${context.config.lavalinkHost}:${context.config.lavalinkPort}/version`;
    while (Date.now() - startedAt < timeoutMs) {
      try {
        await fetch(endpoint, { signal: AbortSignal.timeout(3000) });
        return;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
    throw new Error("Lavalink가 제한 시간 안에 준비되지 않았습니다.");
  }

  async function initialize(client) {
    if (!context.config.lavalinkHost) {
      console.warn("[music] Lavalink is not configured; music playback is disabled.");
      return null;
    }
    if (manager) return manager;

    await waitForLavalink();

    manager = new LavalinkManager({
      nodes: [{
        id: context.config.lavalinkNodeId || "main",
        host: context.config.lavalinkHost,
        port: context.config.lavalinkPort,
        authorization: context.config.lavalinkPassword,
        secure: context.config.lavalinkSecure,
        retryAmount: 60,
        retryDelay: 5000,
        retryTimespan: -1,
        closeOnError: false
      }],
      sendToShard: (guildId, payload) => {
        const guild = client.guilds.cache.get(guildId);
        guild?.shard?.send(payload);
      },
      client: { id: client.user.id, username: client.user.username },
      autoSkip: true,
      playerOptions: { defaultSearchPlatform: "ytsearch" }
    });
    manager.on("nodeConnect", (node) => console.log(`[music] Lavalink node connected: ${node.id}`));
    manager.on("nodeError", (node, error) => console.error(`[music] Lavalink node error: ${node.id}`, error));
    manager.nodeManager?.on("error", (node, error) => {
      console.error(`[music] Lavalink connection error: ${node?.id || "unknown"}`, error);
    });
    manager.on("trackStart", async (player, track) => {
      if (track?.info?.identifier) failedTrackIds.delete(track.info.identifier);
      console.log(`[music] track started: ${track?.info?.title || "unknown"} (${player.guildId})`);
      await refreshPanelMessages(player.guildId);
      await refreshQueueMessage(player.guildId);
    });
    manager.on("trackError", (player, track, payload) => {
      if (track?.info?.identifier) failedTrackIds.add(track.info.identifier);
      console.error(`[music] track error: ${track?.info?.title || "unknown"} (${player.guildId})`, payload);
    });
    manager.on("trackStuck", (player, track, payload) => {
      console.error(`[music] track stuck: ${track?.info?.title || "unknown"} (${player.guildId})`, payload);
    });
    manager.on("queueEnd", async (player, track) => {
      if (track?.info?.identifier && failedTrackIds.delete(track.info.identifier)) return;
      const settings = await getPanelSettings(player.guildId);
      if (!settings.autoplay || !track) return;
      const title = track.info?.title || "";
      const author = track.info?.author || "";
      await enqueueQuery(player, `${author} ${title} 관련곡`.trim(), { id: "autoplay", username: "VC Music" })
        .catch((error) => console.error("[music] related autoplay failed:", error));
    });
    await manager.init({ ...client.user });
    return manager;
  }

  function getManager() {
    return manager;
  }

  async function registerPanelChannel(guildId, channelId) {
    if (!guildId || !channelId) return;
    panelChannels.add(String(channelId));
    await context.services.guildState.patch(guildId, (state) => {
      state.music ??= {};
      state.music.panelChannelIds ??= [];
      if (!state.music.panelChannelIds.includes(String(channelId))) state.music.panelChannelIds.push(String(channelId));
      return state;
    });
  }

  async function registerPanelMessage(guildId, channelId, messageId) {
    await registerPanelChannel(guildId, channelId);
    await context.services.guildState.patch(guildId, (state) => {
      state.music ??= {};
      state.music.panelMessages ??= [];
      state.music.panelMessages = state.music.panelMessages.filter((item) => item.channelId !== String(channelId));
      state.music.panelMessages.push({ channelId: String(channelId), messageId: String(messageId) });
      return state;
    });
  }

  function registerQueueMessage(guildId, message) {
    if (guildId && message) queueMessages.set(String(guildId), message);
  }

  function voiceChannel(interaction) {
    const channel = interaction.member?.voice?.channel;
    if (!channel) throw new Error("먼저 음성 채널에 들어가 주세요.");
    if (!channel.joinable || !channel.speakable) throw new Error("봇에 음성 채널 연결 및 말하기 권한이 필요합니다.");
    return channel;
  }

  function readyManager() {
    if (!manager) throw new Error("Lavalink가 연결되지 않았습니다. 관리자에게 서버 설정을 확인해 주세요.");
    const node = manager.nodeManager?.getNode?.(context.config.lavalinkNodeId || "main");
    if (!node || node.connected !== true) {
      throw new Error("Lavalink가 아직 연결 중입니다. 잠시 후 다시 시도해 주세요.");
    }
    return manager;
  }

  async function enqueueQuery(player, query, requester) {
    const cleanQuery = String(query || "").replace(/\s+관련곡\s*$/i, "").trim();
    const searchQueries = [
      `ytsearch:${query}`,
      cleanQuery && `ytmsearch:${cleanQuery}`,
      cleanQuery && `ytsearch:${cleanQuery}`
    ].filter(Boolean);
    let result = null;
    for (const searchQuery of searchQueries) {
      result = await withTimeout(
        player.search(searchQuery, requester),
        "관련 곡 검색 응답이 늦어 자동재생을 건너뛰었습니다."
      );
      if (result?.tracks?.length) break;
    }
    if (!result?.tracks?.length) throw new Error("관련 음원을 찾지 못했습니다.");
    const track = result.tracks[0];
    await player.queue.add(track);
    if (!player.playing) await player.play();
    return track;
  }

  async function play(interaction, query) {
    const channel = voiceChannel(interaction);
    const active = readyManager();
    let player = active.getPlayer?.(interaction.guildId);
    let createdPlayer = false;
    if (!player) {
      player = active.createPlayer({ guildId: interaction.guildId, voiceChannelId: channel.id, textChannelId: interaction.channelId, selfDeaf: true });
      createdPlayer = true;
    } else if (player.voiceChannelId !== channel.id) {
      await player.changeVoiceState({ voiceChannelId: channel.id });
    }
    try {
      if (createdPlayer) await player.connect();
      const musicSettings = await context.services.guildState.ensure(interaction.guildId).then((state) => state.music || {});
      await player.setVolume(Number.isInteger(musicSettings.defaultVolume) ? musicSettings.defaultVolume : 50);

      const result = await withTimeout(
        player.search(
          /^https?:\/\//i.test(query) ? query : `ytsearch:${query}`,
          interaction.user
        ),
        "YouTube 검색 응답이 늦어 재생을 취소했습니다. 잠시 후 다시 시도해 주세요."
      );
      if (!result?.tracks?.length) throw new Error("검색 결과를 찾지 못했습니다.");
      const track = result.tracks[0];
      player.queue.add(track);
      if (!player.playing) await player.play();
      await refreshPanelMessages(interaction.guildId);
      await refreshQueueMessage(interaction.guildId);
      return track;
    } catch (error) {
      if (createdPlayer) await player.destroy("playback setup failed").catch(() => {});
      throw error;
    }
  }

  async function pause(guildId) {
    const player = readyManager().getPlayer?.(guildId);
    if (!player) throw new Error("현재 재생 중인 음악이 없습니다.");
    await player.pause();
  }

  async function togglePause(guildId) {
    const player = readyManager().getPlayer?.(guildId);
    if (!player) throw new Error("현재 재생 중인 음악이 없습니다.");
    if (player.paused) {
      await player.resume();
    } else {
      await player.pause();
    }
    await refreshPanelMessages(guildId);
    return player.paused;
  }

  async function skip(guildId) {
    const player = readyManager().getPlayer?.(guildId);
    if (!player) throw new Error("현재 재생 중인 음악이 없습니다.");
    await player.skip();
  }

  async function previous(guildId) {
    const player = readyManager().getPlayer?.(guildId);
    if (!player) throw new Error("현재 재생 중인 음악이 없습니다.");
    const previousTrack = await player.queue.shiftPrevious();
    if (!previousTrack) throw new Error("이전 곡이 없습니다.");
    await player.play({ clientTrack: previousTrack });
  }

  async function stop(guildId) {
    const player = readyManager().getPlayer?.(guildId);
    if (!player) throw new Error("현재 재생 중인 음악이 없습니다.");
    await player.destroy("stopped by user");
    await refreshPanelMessages(guildId);
    await refreshQueueMessage(guildId);
  }

  function waitForTtsTrack(player, trackUri) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("TTS 트랙 재생 시간이 초과되었습니다."));
      }, 120000);
      const cleanup = () => {
        clearTimeout(timer);
        manager.off("trackEnd", onEnd);
        manager.off("trackError", onError);
        manager.off("trackStuck", onStuck);
      };
      const isTarget = (track) => track?.info?.uri === trackUri;
      const onEnd = (endedPlayer, track) => {
        if (endedPlayer !== player || !isTarget(track)) return;
        cleanup();
        resolve();
      };
      const onError = (failedPlayer, track, error) => {
        if (failedPlayer !== player || !isTarget(track)) return;
        cleanup();
        reject(new Error(error?.message || "TTS 트랙 재생에 실패했습니다."));
      };
      const onStuck = (stuckPlayer, track) => {
        if (stuckPlayer !== player || !isTarget(track)) return;
        cleanup();
        reject(new Error("TTS 트랙 재생이 멈췄습니다."));
      };
      manager.on("trackEnd", onEnd);
      manager.on("trackError", onError);
      manager.on("trackStuck", onStuck);
    });
  }

  async function playTts(guildId, audioUrl) {
    const player = manager?.getPlayer?.(guildId);
    const current = player?.queue?.current;
    if (!player || !current) return false;

    const snapshot = {
      current,
      tracks: [...(player.queue?.tracks || [])],
      position: Math.max(0, Number(player.position || 0)),
      paused: player.paused === true
    };
    let restored = false;
    try {
      await player.queue.splice(0, player.queue.tracks.length);
      const result = await withTimeout(
        player.search(audioUrl, { id: "tts", username: "VC TTS" }),
        "TTS 음성 트랙을 불러오지 못했습니다."
      );
      const ttsTrack = result?.tracks?.[0];
      if (!ttsTrack) throw new Error("TTS 음성 트랙을 찾지 못했습니다.");
      const finished = waitForTtsTrack(player, ttsTrack.info?.uri || audioUrl);
      await player.play({ clientTrack: ttsTrack });
      await finished;
    } finally {
      await player.queue.splice(0, player.queue.tracks.length).catch(() => {});
      try {
        await player.queue.add(snapshot.tracks);
        const duration = Number(snapshot.current.info?.duration || 0);
        const position = duration > 0 ? Math.min(snapshot.position, Math.max(0, duration - 1000)) : snapshot.position;
        await player.play({ clientTrack: snapshot.current, position });
        if (snapshot.paused) await player.pause();
        restored = true;
        await refreshPanelMessages(guildId);
        await refreshQueueMessage(guildId);
      } finally {
        if (!restored) console.error(`[music] failed to restore music after TTS (${guildId})`);
      }
    }
    return true;
  }

  async function suspendForTts(guildId) {
    const player = manager?.getPlayer?.(guildId);
    const current = player?.queue?.current;
    if (!player || !current) return null;

    const snapshot = {
      current: {
        encoded: current.encoded,
        info: current.info,
        userData: current.userData,
        requester: current.requester
      },
      tracks: [...(player.queue?.tracks || [])],
      position: Math.max(0, Number(player.position || 0)),
      voiceChannelId: player.voiceChannelId,
      textChannelId: player.textChannelId,
      volume: player.volume,
      paused: player.paused === true
    };
    await player.destroy("temporarily stopped for TTS");
    await refreshPanelMessages(guildId);
    await refreshQueueMessage(guildId);
    return snapshot;
  }

  async function resumeAfterTts(guildId, snapshot) {
    if (!snapshot?.current || !manager) return;
    const player = manager.createPlayer({
      guildId,
      voiceChannelId: snapshot.voiceChannelId,
      textChannelId: snapshot.textChannelId,
      selfDeaf: true
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 750));
      await player.connect();
      if (snapshot.volume != null) await player.setVolume(snapshot.volume);
      for (const track of snapshot.tracks) await player.queue.add(track);
      const duration = Number(snapshot.current.info?.duration || 0);
      const position = duration > 0 ? Math.min(snapshot.position, Math.max(0, duration - 1000)) : snapshot.position;
      try {
        await player.play({ clientTrack: snapshot.current, position });
      } catch (error) {
        console.warn(`[music] track object restore failed for ${guildId}: ${error.message || error}`);
        await player.play({
          track: {
            encoded: snapshot.current.encoded,
            requester: snapshot.current.requester,
            userData: snapshot.current.userData
          },
          position
        });
      }
      if (snapshot.paused) await player.pause();
      await refreshPanelMessages(guildId);
      await refreshQueueMessage(guildId);
    } catch (error) {
      await player.destroy("TTS music restore failed").catch(() => {});
      throw error;
    }
  }

  async function setVolume(guildId, volume) {
    const player = readyManager().getPlayer?.(guildId);
    if (player) await player.setVolume(volume);
    await context.services.guildState.patch(guildId, (state) => {
      state.music ??= {};
      state.music.defaultVolume = volume;
      return state;
    });
    await refreshPanelMessages(guildId);
  }

  async function refreshPanelMessages(guildId) {
    const state = await context.services.guildState.ensure(guildId);
    const payload = buildMusicPanelPayload(await getPanelSettings(guildId));
    for (const item of state.music?.panelMessages || []) {
      const channel = await context.client?.channels?.fetch(item.channelId).catch(() => null);
      const panel = await channel?.messages?.fetch(item.messageId).catch(() => null);
      await panel?.edit(payload).catch((error) => {
        console.warn(`[music] panel refresh failed for ${item.messageId}: ${error.message}`);
      });
    }
  }

  async function refreshQueueMessage(guildId) {
    const message = queueMessages.get(String(guildId));
    if (!message) return;
    await message.edit(buildMusicQueuePayload(getQueue(guildId))).catch(() => {
      queueMessages.delete(String(guildId));
    });
  }

  async function getPanelSettings(guildId) {
    const state = await context.services.guildState.ensure(guildId);
    const player = manager?.getPlayer?.(guildId);
    return {
      volume: Number.isInteger(state.music?.defaultVolume) ? state.music.defaultVolume : 50,
      autoplay: state.music?.autoplay !== false,
      voiceChannelId: player?.voiceChannelId || "",
      currentTrack: player?.queue?.current || null,
      paused: player?.paused === true
    };
  }

  async function toggleAutoplay(guildId) {
    const settings = await getPanelSettings(guildId);
    const autoplay = !settings.autoplay;
    await context.services.guildState.patch(guildId, (state) => {
      state.music ??= {};
      state.music.autoplay = autoplay;
      return state;
    });
    await refreshPanelMessages(guildId);
    return autoplay;
  }

  function getQueue(guildId) {
    const player = manager?.getPlayer?.(guildId);
    return {
      current: player?.queue?.current || null,
      tracks: player?.queue?.tracks || []
    };
  }

  function getQueuedTrack(guildId, index) {
    const player = manager?.getPlayer?.(guildId);
    const trackIndex = Number(index);
    if (!player || !Number.isInteger(trackIndex) || trackIndex < 0) return null;
    return player.queue?.tracks?.[trackIndex] || null;
  }

  async function removeQueuedTrack(guildId, index) {
    const player = manager?.getPlayer?.(guildId);
    const trackIndex = Number(index);
    if (!player || !Number.isInteger(trackIndex) || trackIndex < 0 || trackIndex >= (player.queue?.tracks?.length || 0)) {
      throw new Error("해당 대기열 곡을 찾을 수 없습니다.");
    }
    const [removed] = player.queue.tracks.splice(trackIndex, 1);
    await refreshQueueMessage(guildId);
    return removed;
  }

  async function hasActivePanelMessage(guildId, channelId) {
    const state = await context.services.guildState.ensure(guildId);
    const entry = (state.music?.panelMessages || []).find((item) => item.channelId === String(channelId));
    if (!entry) return false;

    const channel = await context.client?.channels?.fetch(String(channelId)).catch(() => null);
    const panel = await channel?.messages?.fetch(entry.messageId).catch(() => null);
    if (panel) {
      panelChannels.add(String(channelId));
      return true;
    }

    panelChannels.delete(String(channelId));
    await context.services.guildState.patch(guildId, (current) => {
      current.music ??= {};
      current.music.panelMessages = (current.music.panelMessages || []).filter((item) => item.messageId !== entry.messageId);
      current.music.panelChannelIds = (current.music.panelChannelIds || []).filter((id) => id !== String(channelId));
      return current;
    });
    return false;
  }

  async function handlePanelMessage(message) {
    if (!message.guild || message.author?.bot) return false;
    if (!await hasActivePanelMessage(message.guildId, message.channelId)) return false;
    const query = message.content?.trim();
    if (!query) return false;
    await message.delete().catch(() => {});
    try {
      const track = await play({
        guildId: message.guildId,
        channelId: message.channelId,
        member: message.member,
        user: message.author
      }, query);
      const notice = await message.channel.send({ content: `🎵 **${track.info?.title || query}**을(를) 대기열에 추가했습니다.` }).catch(() => null);
      if (notice) setTimeout(() => notice.delete().catch(() => {}), 3000);
    } catch (error) {
      if (error.message === "먼저 음성 채널에 들어가 주세요.") {
        const notice = await message.channel.send({ content: "먼저 음성채널에 들어와 주세요." }).catch(() => null);
        if (notice) setTimeout(() => notice.delete().catch(() => {}), 3000);
      }
      console.warn(`[music] panel request failed for ${query}: ${error.message}`);
    }
    return true;
  }

  return { initialize, getManager, registerPanelChannel, registerPanelMessage, registerQueueMessage, getPanelSettings, getQueue, getQueuedTrack, removeQueuedTrack, handlePanelMessage, play, pause, togglePause, previous, skip, stop, playTts, setVolume, toggleAutoplay };
}
