/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 可选：外部对象存储（如 Cloudflare R2）的数据基址，例如 https://data.example.com */
  readonly VITE_DATA_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
