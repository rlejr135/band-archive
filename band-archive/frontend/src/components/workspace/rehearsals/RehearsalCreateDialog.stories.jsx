import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { userEvent } from 'storybook/test';
import { INITIAL_VIEWPORTS } from 'storybook/viewport';
import { WorkspaceContext } from '../WorkspaceContext.jsx';
import { RehearsalCreateDialog } from './RehearsalCreateDialog.jsx';
import { RehearsalForm } from './RehearsalForm.jsx';
import '../BandWorkspace.css';

const workspace = {
  band: { id: 1, default_visibility: 'MEMBERS' },
  workspaceKey: 'storybook-rehearsal',
  api: {
    requestJson: async (path) => path.includes('/search-places') ? [] : { songs: [{ id: 11, title: '첫 번째 곡' }] },
  },
};
const savingWorkspace = {
  ...workspace,
  api: {
    requestJson: async (path, options) => {
      if (options?.method !== 'POST') return workspace.api.requestJson(path);
      return new Promise((resolve) => options.signal.addEventListener('abort', resolve, { once: true }));
    },
  },
};

const DialogExample = ({ keepSaving = false }) => {
  const [open, setOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const trigger = useRef(null);
  const close = () => setOpen(false);
  return <MemoryRouter><WorkspaceContext.Provider value={keepSaving ? savingWorkspace : workspace}>
    <button ref={trigger} type="button" className="secondary-btn" onClick={() => setOpen(true)}>새 합주 열기</button>
    {open && <RehearsalCreateDialog saving={saving} onClose={close} returnFocusRef={trigger}>
      <RehearsalForm onDone={close} onCancel={close} onSavingChange={setSaving} />
    </RehearsalCreateDialog>}
  </WorkspaceContext.Provider></MemoryRouter>;
};

const meta = {
  title: 'Schedule/Rehearsal/RehearsalCreateDialog',
  component: DialogExample,
  parameters: {
    layout: 'fullscreen',
    viewport: { options: INITIAL_VIEWPORTS },
    docs: { description: { component: '확정 Rehearsal 생성 대화상자의 포커스 유지·닫기·저장 중 잠금 상태입니다.' } },
  },
};

export default meta;

export const NewRehearsal = {};

export const MobileRehearsal = {
  globals: { viewport: { value: 'iphone12', isRotated: false } },
};

export const Saving = {
  args: { keepSaving: true },
  play: async ({ canvas, canvasElement }) => {
    await userEvent.type(canvas.getByLabelText('제목'), '정기 합주');
    await userEvent.type(canvas.getByLabelText('날짜'), '2026-12-05');
    await userEvent.type(canvas.getByLabelText('시간'), '19:30');
    await userEvent.click(canvas.getByRole('button', { name: '저장', exact: true }));
    canvasElement.querySelector('.rehearsal-form-fields').scrollTop = 0;
  },
};
