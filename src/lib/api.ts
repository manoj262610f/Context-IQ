export const API_BASE_URL = '';

export function apiUrl(path: string): string {
  return path.startsWith('/') ? path : `/${path}`;
}
