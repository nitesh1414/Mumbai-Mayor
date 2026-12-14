import dotenv from 'dotenv';
import {fileURLToPath} from 'node:url';
// Workspace scripts run with server/ as cwd; configuration always lives at the repo root.
dotenv.config({path:fileURLToPath(new URL('../.env',import.meta.url))});
