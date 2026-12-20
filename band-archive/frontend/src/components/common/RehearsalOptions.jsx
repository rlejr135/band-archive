import { rehearsalTypeLabel } from '../../services/rehearsalTypes.js';

// Song references have a stable ID even when two sessions share a date.
export function RehearsalOptions({ rehearsals }) {
  return [...rehearsals].sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id - a.id)
    .map(session => <option key={session.id} value={session.id}>
      {session.date || '날짜 미정'} · {session.title || rehearsalTypeLabel(session.rehearsal_type)}
    </option>);
}
