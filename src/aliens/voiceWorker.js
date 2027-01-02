// Works out every alien and odd sound off the main thread: the first shot of a weapon used to stop the picture for up to a tenth of a second.
import { BANK, render } from './voice.js';
self.onmessage = () => { for (const name of Object.keys(BANK)) { const x = render(name).slice(); self.postMessage({ name, x }, [x.buffer]); } self.postMessage({ done: true }); };
