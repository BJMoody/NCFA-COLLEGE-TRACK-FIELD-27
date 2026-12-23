import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TTS_CACHE_DIR = path.join(__dirname, 'public', 'audio', 'tts-cache');
const TTS_VOICE = 'en-US-AndrewMultilingualNeural';

function neuralTtsPlugin(): Plugin {
  const inflight = new Map<string, Promise<Buffer>>();
  let ttsQueue: Promise<unknown> = Promise.resolve();

  return {
    name: 'ncfa-neural-tts',
    configureServer(server) {
      server.middlewares.use('/api/tts', async (req, res) => {
        try {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1');
          const rawText = (url.searchParams.get('text') ?? '').trim().slice(0, 220);
          if (!rawText) {
            res.statusCode = 400;
            res.end('Missing text query parameter');
            return;
          }

          fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });
          const hash = crypto
            .createHash('sha1')
            .update(`${TTS_VOICE}|${rawText}`)
            .digest('hex');
          const filePath = path.join(TTS_CACHE_DIR, `${hash}.mp3`);

          if (fs.existsSync(filePath)) {
            const cached = fs.readFileSync(filePath);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'audio/mpeg');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            res.end(cached);
            return;
          }

          let pending = inflight.get(hash);
          if (!pending) {
            const runSynth = async (): Promise<Buffer> => {
              let lastErr: unknown;
              for (let attempt = 0; attempt < 3; attempt++) {
                if (attempt > 0) {
                  await new Promise((r) => setTimeout(r, 350 * attempt));
                }
                const tts = new MsEdgeTTS({ enableLogger: false, connectionTimeoutMs: 7000, synthesisTimeoutMs: 9000 });
                let connected = false;
                try {
                  await tts.setMetadata(TTS_VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
                  connected = true;
                  const { audioStream } = tts.toStream(rawText);
                  const chunks: Buffer[] = [];
                  await new Promise<void>((resolve, reject) => {
                    audioStream.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
                    audioStream.on('end', () => resolve());
                    audioStream.on('error', (err: Error) => reject(err));
                  });
                  const buf = Buffer.concat(chunks);
                  if (buf.length < 256) {
                    throw new Error('Empty neural TTS stream');
                  }
                  fs.writeFileSync(filePath, buf);
                  return buf;
                } catch (err) {
                  lastErr = err;
                } finally {
                  if (connected) {
                    try {
                      tts.close();
                    } catch {
                      // ignore close error
                    }
                  }
                }
              }
              throw lastErr ?? new Error('Neural TTS failed');
            };
            const queued = ttsQueue.then(runSynth, runSynth);
            ttsQueue = queued.then(
              () => undefined,
              () => undefined
            );
            pending = queued;
            inflight.set(hash, pending);
            pending.then(
              () => inflight.delete(hash),
              () => inflight.delete(hash)
            );
          }

          const audioBuf = await pending;
          res.statusCode = 200;
          res.setHeader('Content-Type', 'audio/mpeg');
          res.setHeader('Cache-Control', 'public, max-age=86400');
          res.end(audioBuf);
        } catch (err) {
          console.warn('[neural-tts] fallback triggered:', err instanceof Error ? err.message : String(err));
          res.statusCode = 503;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Neural TTS unavailable' }));
        }
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [neuralTtsPlugin()],
  server: {
    port: 5173,
    strictPort: false,
    host: '127.0.0.1',
  },
  preview: {
    port: 8080,
    strictPort: true,
    host: '127.0.0.1',
  },
});
