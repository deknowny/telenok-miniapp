// The URL alone cannot credit an invitation. Only the server verifies initData
// and associates its signed start_param with a recipient. Keep the token in memory.
export function invitation(app, request = fetch) {
  const data = app.initData;
  const start = new URLSearchParams(data).get('start_param');
  if (!start?.startsWith('ci_')) return () => {};

  const auth = request('/v1/auth/telegram', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ init_data: data }),
    keepalive: true,
  }).then(response => response.ok ? response.json() : null).catch(() => null);

  let sent = false;
  return async () => {
    if (sent) return;
    sent = true;
    const session = await auth;
    if (!session?.token) return;
    await request('/v1/call-invite-copy/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.token },
      body: JSON.stringify({ start }),
      keepalive: true,
    }).catch(() => {});
  };
}
