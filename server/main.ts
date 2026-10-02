import { existsSync, writeFileSync } from 'node:fs';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { dataDir, rootDir } from './config.ts';
import { config } from './llm/model.ts';
import { seedDemo } from './story/repo.ts';
import { authRoutes, passwordCheck } from './routes/auth.ts';
import { storyRoutes } from './routes/stories.ts';
import { characterRoutes } from './routes/characters.ts';
import { backupRoutes } from './routes/backup.ts';
import { worldRoutes } from './routes/world.ts';
import { startAutoBackup } from './backup/full.ts';

// Imported cards and avatars arrive as base64 inside JSON.
const app = Fastify({ logger: { level: 'warn' }, bodyLimit: 20 * 1024 * 1024 });

seedDemo();
app.addHook('onRequest', passwordCheck);
await app.register(authRoutes);
await app.register(storyRoutes);
await app.register(characterRoutes);
await app.register(backupRoutes);
await app.register(worldRoutes);

const dist = rootDir + 'dist';
if (existsSync(dist)) {
  await app.register(fastifyStatic, { root: dist });
  app.setNotFoundHandler((_req, reply) => reply.sendFile('index.html'));
}

startAutoBackup();

await app.listen({ host: '0.0.0.0', port: config.port });
// windows/update.bat and stop.bat stop the server through this.
writeFileSync(dataDir + 'server.pid', String(process.pid));
console.log(`一梦已启动：http://localhost:${config.port}`);
console.log(`模型服务：${config.koboldUrl}`);
