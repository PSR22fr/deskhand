const { contextBridge, ipcRenderer: r } = require('electron');
contextBridge.exposeInMainWorld('desk', {
  init: () => r.invoke('init'),
  transcribe: b => r.invoke('transcribe', b),
  send: (ch, v) => { if (['request', 'stop', 'hide', 'reset', 'answer', 'settings', 'height', 'live', 'pcm'].includes(ch)) r.send(ch, v); },
  on: f => r.on('event', (e, m) => f(m)),
});
