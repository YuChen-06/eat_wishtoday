import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { errorMessage, requestJson } from '../api-client';
import './admin-auth.css';

export function AdminSignIn({ onSuccess }: { onSuccess: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    try {
      await requestJson('/api/admin-auth/sign-in', {
        method: 'POST', body: JSON.stringify({ username: fields.get('username'), password: fields.get('password') }),
      });
      form.reset();
      onSuccess();
    } catch (failure) {
      (form.elements.namedItem('password') as HTMLInputElement).value = '';
      setError(errorMessage(failure, '登录失败，请重试'));
    } finally {
      setBusy(false);
    }
  }

  return <form className="admin-sign-in admin-form" onSubmit={event => void signIn(event)}>
    <h1>运营后台登录</h1>
    <label>用户名<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={128}/></label>
    <label>密码<input name="password" type="password" autoComplete="current-password" required maxLength={128}/></label>
    {error && <p role="alert">{error}</p>}
    <button className="primary-button" disabled={busy}>{busy ? '登录中…' : '登录'}</button>
    <Link to="/">返回首页</Link>
  </form>;
}
