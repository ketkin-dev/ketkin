/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Gốc API server đồng bộ, vd https://api.example.org. Bỏ trống = app chỉ lưu trên máy. */
  readonly VITE_API_ORIGIN?: string;
}
