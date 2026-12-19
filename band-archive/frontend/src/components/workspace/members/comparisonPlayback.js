// Both clocks are media clocks. Buffering must never advance the other track.
export function comparisonPlayback(youtube, media, report) {
  let active = 0;
  let running = false;
  let resume = null;
  let timer;
  let generation = 0;
  let ranges;
  let started = false;
  let deadline;
  const time = i => i ? media.currentTime : youtube.getCurrentTime();
  function pause(message = '') {
    generation++;
    clearInterval(timer);
    if (running) resume = started ? time(active) : ranges[active][0];
    running = false;
    youtube.pauseVideo();
    media.pause();
    report({ active, running, resume, message });
  }
  function start(index, at) {
    const token = ++generation;
    active = index;
    running = true;
    started = false;
    deadline = Date.now() + 12000;
    report({ active, running, position: at });
    if (index === 0) {
      media.pause();
      youtube.seekTo(at, true);
      youtube.playVideo();
    } else {
      youtube.pauseVideo();
      media.currentTime = at;
      media.play().catch(() => {
        if (token === generation) pause('합주 미디어 재생이 차단됐습니다. 이어 듣기를 눌러 주세요.');
      });
    }
  }
  function next() {
    start(1-active, ranges[1-active][0]);
  }
  function tick() {
    if (!running) return;
    const position = time(active);
    const [a,b] = ranges[active];
    const playing = active ? !media.paused && !media.seeking : youtube.getPlayerState() === 1;
    if (!started) {
      // A seek can briefly report the last loop's B before the new A loads.
      if (playing && position >= a-.1 && position < b) started = true;
      else if (Date.now() >= deadline) pause('재생을 시작하지 못했습니다. 플레이어를 확인하고 이어 듣기를 눌러 주세요.');
      return;
    }
    if (position >= b) next();
    else if (playing) report({ active, running, position });
  }
  return {
    toggle(selection) {
      if (running) return pause();
      ranges = selection;
      const [a,b] = ranges[active];
      start(active, resume !== null && resume >= a && resume < b ? resume : a);
      timer = setInterval(tick, 50);
    },
    ended(index) {
      if (running && index === active && started) next();
    },
    paused(index) {
      if (running && active === index && started && (index ? !media.ended && media.paused : youtube.getPlayerState() === 2)) pause();
    },
    manualPlay(index) {
      if (running && index !== active) {
        if (index) media.pause();
        else youtube.pauseVideo();
      } else if (!running) {
        if (index) youtube.pauseVideo();
        else media.pause();
      }
    },
    reset() {
      active = 0;
      running = false;
      resume = null;
      pause();
    },
    dispose() {
      generation++;
      clearInterval(timer);
      running = false;
      if (!media.paused) media.pause();
    },
  };
}
