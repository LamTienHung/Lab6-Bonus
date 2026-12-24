import { useId, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { getIdentity } from '../lib/identity';

const MAX_BYTES = 5 * 1024 * 1024;
const ResponseSchema = z.union([z.object({ type: z.string(), url: z.url() }), z.object({ error: z.string() })]);

export function AvatarForm() {
  const id = useId();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const body = new FormData(event.currentTarget); // the browser writes the multipart boundary
    const file = body.get('avatar');
    if (!(file instanceof File) || file.size === 0) return setMessage({ ok: false, text: 'Choose an image first.' });
    if (file.size > MAX_BYTES) return setMessage({ ok: false, text: 'Image must be 5 MB or smaller' });

    setBusy(true);
    try {
      const token = await (await getIdentity()).getToken();
      const res = await fetch('/api/v2/avatar', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body,
      });
      const data = ResponseSchema.parse(await res.json());
      setMessage('error' in data ? { ok: false, text: data.error } : { ok: true, text: `Accepted as ${data.type}` });
    } catch {
      setMessage({ ok: false, text: 'Upload failed. Try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="avatar-title">
      <h2 id="avatar-title">Avatar</h2>
      <form onSubmit={(e) => void handleSubmit(e)}>
        <label htmlFor={id}>Image (JPEG, PNG or WebP, up to 5 MB)</label>
        <input id={id} name="avatar" type="file" accept="image/jpeg,image/png,image/webp" />
        <button type="submit" aria-disabled={busy}>
          Upload
        </button>
      </form>
      {message && (
        <p role="alert" className={message.ok ? 'ok' : 'error'}>
          {message.text}
        </p>
      )}
    </section>
  );
}
