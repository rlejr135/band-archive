export const BAND_THEMES = [
  { id: 'signal', name: 'Signal Live', description: '선명한 색과 굵은 타이포의 공연 포스터' },
  { id: 'night', name: 'Midnight Studio', description: '짙은 보랏빛 스튜디오와 따뜻한 복숭아빛 조명' },
  { id: 'paper', name: 'Paper Archive', description: '따뜻한 종이 질감의 편집형 아카이브' },
  { id: 'blue', name: 'Blue Room', description: '차분한 블루와 여백 중심의 작업 공간' },
  { id: 'grid', name: 'Gridline', description: '흑백 작업 화면에 청록 포인트와 한 줄씩 읽는 게시글' },
  { id: 'velvet', name: 'Velvet Sessions', description: '와인색 무대 조명과 큼직한 공지 카드' },
];

export function normalizeBandTheme(theme) {
  return BAND_THEMES.some(({ id }) => id === theme) ? theme : 'signal';
}
