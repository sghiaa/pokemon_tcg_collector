import { useRef, useState } from 'react';
import { decodeProfile, encodeProfile, PROFILE_HASH } from './profile';

export default function ProfileDialog({ owned, onView }) {
  const dialog = useRef(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const code = encodeProfile(owned);
  const link = window.location.origin + import.meta.env.BASE_URL + PROFILE_HASH + code;

  async function copy(field, label) {
    try {
      await navigator.clipboard.writeText(field.value);
      setMessage(label + ' copied.');
    } catch {
      field.focus();
      field.select();
      setMessage('Copy the selected text manually.');
    }
  }

  function viewProfile(event) {
    event.preventDefault();
    const input = event.currentTarget.elements.profile.value.trim();
    const value = input.includes(PROFILE_HASH) ? input.split(PROFILE_HASH).at(-1) : input;
    if (!decodeProfile(value)) {
      setError('Invalid profile. Paste the complete code or link.');
      return;
    }
    dialog.current.close();
    onView(value);
  }

  return (
    <>
      <button className="nav-link" onClick={() => dialog.current.showModal()}>
        Share / Import Profile
      </button>
      <dialog className="profile-dialog" ref={dialog} aria-labelledby="share-title"
        onClose={() => { setMessage(''); setError(''); }}>
        <div className="profile-row">
          <h2 id="share-title">Share my profile</h2>
          <button className="nav-link" onClick={() => dialog.current.close()}>Close</button>
        </div>
        <p>Anyone with the link or code can view a read-only snapshot of your full collection
          ({owned.size} owned). Share again to include later changes.</p>
        {[['link', link], ['code', code]].map(([label, value]) => (
          <div className="profile-row" key={label}>
            <input aria-label={'Profile ' + label} readOnly value={value} onFocus={e => e.target.select()} />
            <button className="nav-link active"
              onClick={e => copy(e.currentTarget.previousElementSibling, 'Profile ' + label)}>
              Copy {label}
            </button>
          </div>
        ))}
        <div role="status">{message}</div>
        <form onSubmit={viewProfile}>
          <h2>Import a profile</h2>
          <p>View another collection without changing yours.</p>
          <textarea name="profile" aria-label="Profile code or link" placeholder="Paste a profile code or link"
            required rows={3} onChange={() => setError('')} />
          {error && <p role="alert">{error}</p>}
          <button className="nav-link active">View profile</button>
        </form>
      </dialog>
    </>
  );
}
