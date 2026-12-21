import { useRef, useState } from 'react';
import RehearsalTypeBadge from '../../calendar/RehearsalTypeBadge.jsx';
import { RehearsalTabs } from '../AvailabilityCalendar.jsx';
import { ContentWorkspace } from '../ContentWorkspace.jsx';
import { useWorkspace } from '../WorkspaceContext.jsx';
import { RehearsalDetail } from './RehearsalDetail.jsx';
import { RehearsalForm } from './RehearsalForm.jsx';
import { RehearsalCreateDialog } from './RehearsalCreateDialog.jsx';
import './RehearsalWorkspace.css';

function CreateRehearsal({ onDone, onCancel, returnFocusRef, fallbackFocusRef }) {
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const reportSaving = value => { savingRef.current = value; setSaving(value); };
  const cancel = () => { if (!savingRef.current) onCancel(); };
  return <RehearsalCreateDialog saving={saving} onClose={cancel} returnFocusRef={returnFocusRef} fallbackFocusRef={fallbackFocusRef}>
    <RehearsalForm onDone={onDone} onCancel={cancel} onSavingChange={reportSaving} />
  </RehearsalCreateDialog>;
}

export const RehearsalWorkspace = () => {
  const { band, workspaceKey } = useWorkspace();
  return <>
    <RehearsalTabs band={band} />
    <ContentWorkspace key={`${workspaceKey}:${band.id}:rehearsals`} kind="rehearsal"
      Form={RehearsalForm} Detail={RehearsalDetail} CreateDialog={CreateRehearsal}
      renderMeta={(entry, visibility) => <>
        <span>{entry.date}</span>
        <span className="rehearsal-row-meta">
          <RehearsalTypeBadge type={entry.rehearsal_type} />
          <small>{visibility} · {entry.status || (entry.songs?.length ? `${entry.songs.length}곡` : '')}</small>
        </span>
      </>}
    />
  </>;
};
