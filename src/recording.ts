type RecordingPhase = 'idle' | 'requesting' | 'recording' | 'stopping';

export function formatDuration(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

export function createRecording(onChange: () => void, onTick: (milliseconds: number) => void) {
  let phase: RecordingPhase = 'idle';
  let recorder: MediaRecorder | undefined;
  let pendingRequest: symbol | undefined;
  let startedAt = 0;
  let stoppedAt = 0;
  let timer: number | undefined;
  let clip: { url: string; duration: number; audio: HTMLAudioElement } | undefined;
  let error = '';

  const elapsed = () => (stoppedAt || performance.now()) - startedAt;

  function clearClip() {
    if (!clip) return;
    const {audio, url} = clip;
    clip = undefined;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    URL.revokeObjectURL(url);
  }

  function storeClip(blob: Blob) {
    clearClip();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    clip = {url, duration: elapsed(), audio};
    for (const event of ['play', 'pause', 'ended']) {
      audio.addEventListener(event, () => {
        if (clip?.audio === audio) onChange();
      });
    }
  }

  async function start() {
    error = '';
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      error = 'Запись недоступна. Откройте макет в браузере по HTTPS или на localhost.';
      onChange();
      return;
    }
    const request = Symbol();
    pendingRequest = request;
    phase = 'requesting';
    clip?.audio.pause();
    onChange();

    let stream: MediaStream | undefined;
    const releaseStream = () => stream?.getTracks().forEach(track => track.stop());
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio: true});
      if (pendingRequest !== request) {
        releaseStream();
        return;
      }
      const current = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const finish = () => {
        clearInterval(timer);
        releaseStream();
        recorder = undefined;
        phase = 'idle';
      };
      current.addEventListener('dataavailable', event => {
        if (event.data.size) chunks.push(event.data);
      });
      current.addEventListener('error', () => {
        if (recorder !== current) return;
        finish();
        error = 'Запись прервалась. Попробуйте ещё раз.';
        onChange();
      });
      current.addEventListener('stop', () => {
        if (recorder !== current) return;
        finish();
        const blob = new Blob(chunks, {type: current.mimeType || chunks[0]?.type});
        if (blob.size) storeClip(blob);
        else error = 'Аудио не записалось. Попробуйте ещё раз.';
        onChange();
      });
      current.start();
      pendingRequest = undefined;
      recorder = current;
      startedAt = performance.now();
      stoppedAt = 0;
      phase = 'recording';
      timer = window.setInterval(() => onTick(elapsed()), 200);
      onChange();
    } catch (cause) {
      releaseStream();
      if (pendingRequest !== request) return;
      pendingRequest = undefined;
      phase = 'idle';
      const name = cause instanceof DOMException ? cause.name : '';
      error = name === 'NotAllowedError' || name === 'SecurityError'
        ? 'Разрешите доступ к микрофону в настройках браузера.'
        : name === 'NotFoundError'
          ? 'Микрофон не найден. Подключите его и попробуйте ещё раз.'
          : 'Не удалось начать запись. Проверьте микрофон и попробуйте ещё раз.';
      onChange();
    }
  }

  function stopRecording() {
    if (phase === 'requesting') {
      pendingRequest = undefined;
      phase = 'idle';
      onChange();
    } else if (phase === 'recording' && recorder?.state === 'recording') {
      stoppedAt = performance.now();
      phase = 'stopping';
      clearInterval(timer);
      recorder.stop();
      onChange();
    }
  }

  function toggleRecording() {
    if (phase === 'idle') void start();
    else if (phase === 'recording') stopRecording();
  }

  async function togglePlayback() {
    const audio = clip?.audio;
    if (!audio || phase !== 'idle') return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    if (error) {
      error = '';
      onChange();
    }
    try {
      await audio.play();
    } catch {
      if (clip?.audio !== audio || phase !== 'idle') return;
      error = 'Не удалось воспроизвести аудиозапись.';
      onChange();
    }
  }

  function remove() {
    clearClip();
    error = '';
    onChange();
  }

  window.addEventListener('pagehide', () => {
    stopRecording();
    clip?.audio.pause();
  });

  return {
    get phase() { return phase; },
    get duration() { return phase === 'idle' ? clip?.duration : elapsed(); },
    get playing() { return Boolean(clip && !clip.audio.paused && !clip.audio.ended); },
    get error() { return error; },
    toggleRecording,
    stopRecording,
    togglePlayback,
    remove
  };
}
