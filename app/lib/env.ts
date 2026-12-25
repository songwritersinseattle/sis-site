import "dotenv/config";
import { loadEnv } from "@ballast-js/config/react-router";
import { sstSecrets } from "@ballast-js/config/sst-secrets";
import { manifest } from "./envManifest";

export const env = loadEnv(manifest, { secrets: sstSecrets });

export type Env = typeof env;
