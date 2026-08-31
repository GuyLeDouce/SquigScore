import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { api } from '../api/client';

const schema = z.object({ configured: z.boolean(), authenticated: z.boolean(), csrfToken: z.string().optional() });
export function AuthControls() {
  const client = useQueryClient();
  const auth = useQuery({ queryKey: ['auth'], queryFn: () => api('/auth/status', schema) });
  const logout = async () => { if (!auth.data?.csrfToken) return; await fetch('/api/auth/logout', { method: 'POST', headers: { 'x-csrf-token': auth.data.csrfToken } }); await client.invalidateQueries({ queryKey: ['auth'] }); };
  if (!auth.data?.configured) return null;
  if (!auth.data.authenticated) return <a className="nav-login" href="/api/auth/discord">Sign in with Discord</a>;
  return <span className="auth-controls"><Link to="/me">My Score</Link><button className="nav-logout" onClick={() => void logout()}>Log out</button></span>;
}
