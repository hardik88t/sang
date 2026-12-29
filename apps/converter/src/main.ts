// The container with ffmpeg in it, as the Dockerfile starts it.
import { BUCKET_HOST, CHUNK } from '@sang/film-jobs/converter';
import { serve } from './server.ts';
import { Tasks } from './tasks.ts';

const { PORT = '8080', WORK_DIR = '/tmp', DISK_MB = '2000', BUCKET_URL = `http://${BUCKET_HOST}` } = process.env;

const tasks = new Tasks({ bucket: BUCKET_URL, dir: WORK_DIR, disk: Number(DISK_MB) * 1024 * 1024, chunk: CHUNK });
serve(tasks).listen(Number(PORT), () => {
  console.info('Ready');
});

process.on('SIGTERM', () => {
  void tasks.stop().finally(() => process.exit(0));
});
