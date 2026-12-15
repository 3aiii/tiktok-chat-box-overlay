// MOCK=1: fake live traffic in place of TikTok, YouTube chat and EasyDonate,
// so every widget and the panel can be tried without going live. Events go
// through the same server paths as the real ones (handleIncomingComment for
// Comments, emitLiveEvent for the rest), so the profanity filter, stats, Gift
// history, song requests and TTS all run as they would on stream.

const mockUsers = [
  'nampeung_99', 'kai_gamer', 'pim.streamfan', 'tanawat_th', 'user_888', 'น้องแมว ม.4/3',
  // Emoji nicknames: plain, ZWJ sequence, flag, skin tone, variation selector.
  '🐱น้องแมว🐱', '👨‍👩‍👧 family', '🇹🇭 thai', '👍🏽ok', '❤️ใจ',
];

const mockComments = [
  'สวัสดีค่า มาดูตั้งแต่ต้นเลย',
  '5555 ตลกมาก',
  'ไลฟ์วันนี้กี่โมงจบ',
  'เก่งมากกก',
  'ทำไมเสียงเบาจัง',
  'ขอลิงก์หน่อย',
  'อยู่มาดูตลอดเลยค่ะ',
  'พี่ครับ ฿.฿.฿.฿.฿.฿. ตุก จะจะ ตุก จี๊ ๆ ๆ ตุก จะ จะ ตุก จี๊ ๆ ๆ ตุก จะจะ ตุก จี๊ ๆ ๆ ตุก จะจะเตร',
  '5555555555',
  'สวัสดี สวัสดี สวัสดี',
  'ฮ่าๆๆๆๆๆๆๆๆๆๆๆๆๆๆ',
  'เก่งมาก เก่งมาก เก่งมาก เก่งมาก',
  'จัดไป จัดไป จัดไป จัดไป จัดไป',
  'เก เก  เก เก เก เก เก เก เก เก เก เก เก',
  'ดี ก ก ก   กก ก ก  ก     ก  ปแผ ๔๑+ ๔+๒ ๔๑๒๓๑+๒๑+๒๑+๔ +ูู๑๒ ฿',
];

// YouTube chat, shaped like youtube-chat.js's messages (yt:-prefixed user,
// handle without "@").
const mockYoutubeUsers = ['Somchai_TH', 'lofi_listener', 'มะม่วงหวาน', 'GamerBoy99', 'น้องหมี 🐻'];
const mockYoutubeComments = [
  'มาจาก YouTube ครับ 👋',
  'ดูจากยูทูปอยู่ ภาพชัดมาก',
  'hello from YouTube!',
  'ไลฟ์ทุกวันเลยไหมคะ',
  '555555 ฮามาก',
  'ควย', // dropped by the profanity filter -- never reaches the overlay
];

// Cycled instead of randomised, so a short session exercises every refusal
// path (too long, live stream, missing video, duplicate) instead of depending
// on luck. All ids are real videos. Song names without a link land on the
// panel's title request list.
const mockSongRequests = [
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ', // ok
  'https://youtu.be/9bZkp7q19f0', // ok -- short link form
  'ทางของฝุ่น - อะตอม ชนกันต์', // title request
  'https://www.youtube.com/watch?v=kJQP7kiw5Fk', // ok
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ', // refused: already requested
  'https://www.youtube.com/watch?v=jfKfPfyJRdk', // refused: 1407-day live archive
  'ขอเพลง ลมหนาว', // title request
  'https://www.youtube.com/watch?v=JGwWNGJdvx8', // ok
  'https://www.youtube.com/watch?v=4xDzrJKXOOY', // refused: in-progress live stream
  'https://www.youtube.com/watch?v=fJ9rUzIMcZQ', // ok
  'https://www.youtube.com/watch?v=zzzzzzzzzzz', // refused: no such video
  'https://www.youtube.com/shorts/60ItHLz5WEA', // ok -- shorts form
  'Shape of You', // title request
  'https://www.youtube.com/watch?v=OPf0YbXqDm0', // ok
];

const mockGifts = [
  { name: 'Rose', diamonds: 1, image: 'https://p16-webcast.tiktokcdn.com/img/maliva/webcast-va/968820bc85e274713c795a6aef3f7c67~tplv-obj.png' },
  { name: 'Ice Cream Cone', diamonds: 1, image: '' },
  { name: 'Glow Stick', diamonds: 1, image: '' },
  { name: 'Finger Heart', diamonds: 5, image: '' },
  { name: 'Doughnut', diamonds: 30, image: '' },
  { name: 'Hand Hearts', diamonds: 100, image: '' },
];

const mockDonationNotes = ['', 'สู้ๆ นะครับ', 'ค่าขนม 🍰', 'ขอเพลงหน่อยค่ะ', ''];

const randomItem = (list) => list[Math.floor(Math.random() * list.length)];
const mockAvatar = (nickname) => `https://i.pravatar.cc/150?u=${encodeURIComponent(nickname)}`;
const mockViewer = (nickname) => ({ platform: 'tiktok', user: nickname, nickname, avatarUrl: mockAvatar(nickname) });

function startMockLive({ handleIncomingComment, emitLiveEvent, broadcast }) {
  console.log('MOCK mode: generating fake TikTok, YouTube chat and donation traffic instead of connecting.');

  setInterval(() => {
    handleIncomingComment({ type: 'chat', ...mockViewer(randomItem(mockUsers)), comment: randomItem(mockComments) });
  }, 2500);

  setInterval(() => {
    const nickname = randomItem(mockYoutubeUsers);
    handleIncomingComment({
      type: 'chat',
      platform: 'youtube',
      user: `yt:${nickname}`,
      nickname,
      avatarUrl: mockAvatar('yt-' + nickname),
      comment: randomItem(mockYoutubeComments),
    });
  }, 3700);

  let songIndex = 0;
  setInterval(() => {
    const nickname = mockUsers[songIndex % mockUsers.length];
    const request = mockSongRequests[songIndex % mockSongRequests.length];
    songIndex += 1;
    handleIncomingComment({ type: 'chat', ...mockViewer(nickname), comment: `/music ${request}` });
  }, 9000);

  setInterval(() => {
    const viewer = mockViewer(randomItem(mockUsers));
    console.log(`[MOCK] ${viewer.nickname} sent a sticker`);
    emitLiveEvent({ type: 'emote', ...viewer, emoteImages: [mockAvatar('sticker-' + Math.floor(Math.random() * 5))] });
  }, 11000);

  setInterval(() => {
    const gift = randomItem(mockGifts);
    const repeatCount = Math.floor(Math.random() * 5) + 1;
    const viewer = mockViewer(randomItem(mockUsers));
    console.log(`[MOCK] ${viewer.nickname} sent ${gift.name} x${repeatCount}`);
    emitLiveEvent({
      type: 'gift',
      ...viewer,
      giftName: gift.name,
      giftImage: gift.image,
      repeatCount,
      diamondCount: gift.diamonds * repeatCount,
    });
  }, 8000);

  setInterval(() => {
    const viewer = mockViewer(randomItem(mockUsers));
    console.log(`[MOCK] ${viewer.nickname} joined`);
    emitLiveEvent({ type: 'member', ...viewer });
  }, 5000);

  // /follow alerts once per user per session, so reusing the nickname as the
  // user id would stop the alerts after every mock name had followed once.
  // The id shows as the @handle on the ticket, so keep it handle-shaped. The
  // first one comes early, so opening /follow doesn't look broken.
  let followSeq = 0;
  const mockFollow = () => {
    followSeq += 1;
    const viewer = mockViewer(randomItem(mockUsers));
    const handle = viewer.nickname.replace(/[^a-z0-9_.]/gi, '').toLowerCase() || 'viewer';
    console.log(`[MOCK] ${viewer.nickname} followed`);
    emitLiveEvent({ type: 'follow', ...viewer, user: `${handle}_${followSeq}` });
  };
  setTimeout(mockFollow, 3000);
  setInterval(mockFollow, 10000);

  // Shaped like donations.js's onDonation, for /walkers donor cats.
  let donationSeq = 0;
  setInterval(() => {
    donationSeq += 1;
    const donation = {
      id: `mock-${donationSeq}`,
      name: randomItem(mockUsers),
      amount: randomItem([20, 40, 50, 100, 200]),
      message: randomItem(mockDonationNotes),
      t: Date.now(),
    };
    console.log(`[MOCK] donation ${donation.name} ${donation.amount} THB`);
    broadcast({ type: 'donation', ...donation });
  }, 20000);
}

module.exports = { startMockLive };
