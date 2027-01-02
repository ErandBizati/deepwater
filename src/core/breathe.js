// Lets waiting messages, workers and input through and goes on at once. A chain of setTimeout(0) costs at least 4 ms a link, which adds up to seconds while loading.
let ch = null; const Q = [];
export const breathe = () => new Promise(r => { if (typeof MessageChannel === 'undefined' || typeof window === 'undefined') { setTimeout(r); return; } if (!ch) { ch = new MessageChannel(); ch.port1.onmessage = () => Q.shift()?.(); } Q.push(r); ch.port2.postMessage(0); });
