import { useId, useRef, useState } from 'react';
import stagePoster from '../components/home/archive-story-stage.png';
import sampleAudio from '../components/workspace/featured-media/storybook-fixtures/sample.wav?no-inline';
import sampleVideo from '../components/workspace/featured-media/storybook-fixtures/sample.webm?no-inline';
import './DesignPreview.css';

const concepts = [
  { id: 'night', name: 'Midnight Studio', description: '짙은 보랏빛 스튜디오와 따뜻한 복숭아빛 조명' },
  { id: 'paper', name: 'Paper Archive', description: '따뜻한 종이 질감의 편집형 아카이브' },
  { id: 'signal', name: 'Signal Live', description: '선명한 색과 굵은 타이포의 공연 포스터' },
  { id: 'blue', name: 'Blue Room', description: '차분한 블루와 여백 중심의 작업 공간' },
  { id: 'grid', name: 'Gridline', description: '흑백 작업 화면에 청록 포인트와 한 줄씩 읽는 게시글' },
  { id: 'velvet', name: 'Velvet Sessions', description: '와인색 무대 조명과 큼직한 공지 카드' },
];

const posts = [
  { id: 'notice', type: '공지', title: '12월 쇼케이스 준비 안내', body: '무대에 올릴 곡과 필요한 장비를 다음 합주 전에 공유해 주세요.', meta: '11.20 · 밴드 공지' },
  { id: 'rehearsal', type: '정기합주', title: '11월 마지막 합주', body: '쇼케이스 후보곡 세 곡을 이어서 맞춰봅니다.', meta: '11.28 토 · 19:00 · 문래 B룸' },
  { id: 'suggestion', type: '다음 곡 제안', title: 'City Lights', body: '느슨한 베이스 라인으로 시작하는 곡이에요. 다음 합주 때 맞춰보고 싶어요.', meta: '11.18 · 베이스 지우' },
];

const palette = [
  ['배경', '--color-background'],
  ['표면', '--color-surface'],
  ['강조', '--color-accent'],
  ['본문', '--color-text'],
  ['위험', '--color-danger'],
];

function DesignPreview() {
  const [theme, setTheme] = useState(concepts[0]);
  const [mediaType, setMediaType] = useState('audio');
  const [confirmed, setConfirmed] = useState(false);
  const dialog = useRef(null);
  const id = useId();

  function showDialog() {
    dialog.current.returnValue = '';
    dialog.current.showModal();
  }

  return (
    <div className="design-lab">
      <header className="dl-toolbar">
        <div className="dl-toolbar-inner">
          <div>
            <strong>Anything 디자인 시안</strong>
            <p>{theme.description}</p>
          </div>
          <div className="dl-options" role="group" aria-label="디자인 스타일">
            {concepts.map((concept) => (
              <button key={concept.id} type="button" className="ui-action-btn" aria-pressed={theme.id === concept.id} onClick={() => setTheme(concept)}>
                {concept.name}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="dl-preview" data-theme={theme.id}>
        <div className="dl-shell">
          <header className="dl-topbar">
            <div className="dl-brand"><span aria-hidden="true">◒</span> Anything <small>Band Archive</small></div>
            <nav className="dl-nav" aria-label="시안 섹션">
              <a className="ui-action-btn" href={`#${id}-posts`}>게시글</a>
              <a className="ui-action-btn" href={`#${id}-media`}>미디어</a>
              <a className="ui-action-btn" href={`#${id}-styles`}>스타일</a>
            </nav>
          </header>

          <main>
            <section className="dl-hero" aria-labelledby={`${id}-hero`}>
              <div className="dl-hero-copy">
                <p className="dl-kicker">BAND WORKSPACE / NOV 2026</p>
                <h1 id={`${id}-hero`}>나이트 웨이브</h1>
                <p>다음 무대까지, 우리가 쌓아가는 연습과 사운드.</p>
                <div className="dl-actions">
                  <a href={`#${id}-media`} className="primary-btn">최근 미디어 듣기</a>
                  <a href={`#${id}-rehearsal`} className="secondary-btn">합주 일정 보기</a>
                </div>
              </div>
              <div className="dl-art" aria-hidden="true">
                <span>NIGHT WAVE / REHEARSAL TAPES</span>
                <strong>AFTER<br />HOURS</strong>
                <b>06</b>
              </div>
            </section>

            <section className="dl-section" id={`${id}-posts`} aria-labelledby={`${id}-posts-heading`}>
              <header className="dl-heading">
                <div>
                  <p className="dl-kicker">BAND FEED</p>
                  <h2 id={`${id}-posts-heading`}>밴드 소식</h2>
                </div>
                <span className="dl-meta">게시글 {posts.length}개</span>
              </header>
              <div className="dl-grid">
                {posts.map((post) => (
                  <article className="dl-card" id={`${id}-${post.id}`} key={post.id} data-kind={post.id}>
                    <span className="dl-badge">{post.type}</span>
                    <h3>{post.title}</h3>
                    <p>{post.body}</p>
                    <span className="dl-meta">{post.meta}</span>
                  </article>
                ))}
              </div>
            </section>

            <section className="dl-section" id={`${id}-media`} aria-labelledby={`${id}-media-heading`}>
              <header className="dl-heading">
                <div>
                  <p className="dl-kicker">LISTEN BACK</p>
                  <h2 id={`${id}-media-heading`}>미디어 재생</h2>
                </div>
                <span className="dl-meta">짧은 로컬 샘플</span>
              </header>
              <article className="dl-media">
                <div className="dl-cover" aria-hidden="true">
                  <span>NIGHT WAVE</span>
                  <strong>AFTER<br />HOURS</strong>
                  <b>06</b>
                </div>
                <div className="dl-player">
                  <span className="dl-badge">대표 미디어</span>
                  <h3>새벽의 합주 · Take 06</h3>
                  <p className="dl-meta">나이트 웨이브 · 11.15 정기합주</p>
                  <div className="dl-actions" role="group" aria-label="미디어 종류">
                    <button type="button" className={mediaType === 'audio' ? 'primary-btn' : 'secondary-btn'} aria-pressed={mediaType === 'audio'} onClick={() => setMediaType('audio')}>음원</button>
                    <button type="button" className={mediaType === 'video' ? 'primary-btn' : 'secondary-btn'} aria-pressed={mediaType === 'video'} onClick={() => setMediaType('video')}>영상</button>
                  </div>
                  {mediaType === 'audio'
                    ? <audio aria-label="합주 음원 샘플" controls preload="metadata" src={sampleAudio} />
                    : <video aria-label="합주 영상 샘플" controls muted playsInline preload="metadata" poster={stagePoster} src={sampleVideo} />}
                </div>
              </article>
            </section>

            <section className="dl-section" id={`${id}-styles`} aria-labelledby={`${id}-style-heading`}>
              <header className="dl-heading">
                <div>
                  <p className="dl-kicker">STYLE SHEET</p>
                  <h2 id={`${id}-style-heading`}>색상과 버튼</h2>
                </div>
              </header>
              <div className="dl-swatches">
                {palette.map(([name, token]) => (
                  <div className="dl-swatch" key={token}>
                    <i aria-hidden="true" style={{ background: `var(${token})` }} />
                    <strong>{name}</strong>
                    <code>{token}</code>
                  </div>
                ))}
              </div>
              <div className="dl-actions">
                <button type="button" className="primary-btn" onClick={showDialog}>확인 창 열기</button>
                <button type="button" className="secondary-btn" onClick={() => setConfirmed(false)}>초기화</button>
                <button type="button" className="primary-btn" disabled>비활성</button>
                <span className="dl-meta dl-status" role="status">{confirmed ? '시안에서 변경을 확인했습니다.' : ''}</span>
              </div>
            </section>
          </main>
        </div>

        <dialog
          className="dl-dialog"
          ref={dialog}
          aria-labelledby={`${id}-dialog-title`}
          aria-describedby={`${id}-dialog-description`}
          onClose={(event) => {
            if (event.currentTarget.returnValue === 'confirm') setConfirmed(true);
          }}
        >
          <p className="dl-kicker">CONFIRMATION</p>
          <h2 id={`${id}-dialog-title`}>변경을 확인할까요?</h2>
          <p id={`${id}-dialog-description`}>확인을 누르면 이 시안에만 완료 표시가 나타납니다.</p>
          <form className="dl-actions" method="dialog">
            <button className="secondary-btn" type="submit" value="cancel">취소</button>
            <button className="primary-btn" type="submit" value="confirm">확인</button>
          </form>
        </dialog>
      </div>
    </div>
  );
}

export default {
  title: 'Design/FE Style Concepts',
  component: DesignPreview,
  parameters: { layout: 'fullscreen' },
};

export const Compare = {};
