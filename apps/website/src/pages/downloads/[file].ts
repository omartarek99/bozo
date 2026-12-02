import { readFileSync } from 'node:fs';
import type { APIRoute, GetStaticPaths } from 'astro';
import { localInstaller } from '../../lib/local-installer';

export const getStaticPaths = (() => {
  const installer = localInstaller();
  return installer ? [{ params: { file: installer.name }, props: { path: installer.path } }] : [];
}) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) => new Response(readFileSync(props.path), {
  headers: { 'Content-Type': 'application/octet-stream' },
});
