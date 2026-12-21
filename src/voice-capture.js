'use strict';
// Hidden microphone page for Moonshine dictation (0.69). It only captures
// audio and passes 16 kHz samples to Maxwell; recognition happens in the voice
// engine process. Closing the window stops the microphone.
(async () => {
  const say = window.maxwellVoice;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const context = new AudioContext({ latencyHint: 'interactive' });
    await context.audioWorklet.addModule('voice-worklet.js');
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, 'maxwell-capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    // A silent path to the output keeps the worklet running.
    const mute = context.createGain();
    mute.gain.value = 0;
    node.port.onmessage = event => say.audio(event.data.samples, event.data.level);
    source.connect(node).connect(mute).connect(context.destination);
    if (context.state !== 'running') await context.resume();
    stream.getAudioTracks()[0]?.addEventListener('ended', () => say.status({ type: 'error', code: 'NO_MIC' }));
    say.status({ type: 'ready', rate: context.sampleRate });
  } catch (error) {
    const name = String(error?.name || '');
    say.status({ type: 'error', code: /NotAllowed|NotFound|NotReadable|Overconstrained|Security/.test(name) ? 'NO_MIC' : 'FAILED', detail: name.slice(0, 40) });
  }
})();
