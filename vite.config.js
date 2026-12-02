import { defineConfig, loadEnv } from 'vite';
import { companionApi } from './server/companion-api.js';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'GROQ_');
  return { plugins:[companionApi(process.env.GROQ_API_KEY || env.GROQ_API_KEY)] };
});
