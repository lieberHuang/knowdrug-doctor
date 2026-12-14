/* Local browser fixtures for simulated phone authorization and invitation attribution. */
const DoctorDemo = (() => {
  const { primaryRep, secondaryRep, read, write, update, uid } = SaishengDemo;
  const contacts = {
    [primaryRep]: { masked: '138 •••• 0000', relay: '00000000001' },
    [secondaryRep]: { masked: '139 •••• 0113', relay: '00000000002' }
  };
  const welcomeId = 'ready-' + primaryRep;
  const [defaultWelcome, ...defaultTopics] = [
    ['welcome', '数字人欢迎视频'],
    ['perioperative', '肺癌围术期，指南为什么把胸腺法新写进去了'],
    ['oncology', '胸腺法新在肿瘤治疗中的优势'],
    ['pd1', 'PD-1时代，免疫调节剂还能一起用吗？']
  ].map(([templateId, title]) => {
    const source = VideoDesk.bundledClip(templateId);
    const id = 'doctor-' + templateId;
    const isIntroduction = templateId === 'welcome';
    return { id, title, type: source.type, isIntroduction, contactAt: isIntroduction ? 8 : null, clip: { ...source, id, title } };
  });
  const exampleInvites = {
    'demo-representative': { repId: primaryRep, videoId: welcomeId },
    'demo-second-representative': { repId: secondaryRep, videoId: 'ready-' + secondaryRep },
    ...Object.fromEntries(defaultTopics.map(video => [video.id, { repId: primaryRep, videoId: video.id }]))
  };
  const entry = new URL(location.href);
  const token = entry.searchParams.get('invite');
  const sampleMode = entry.searchParams.get('demo') === '1' && !token;
  const storedInvitation = () => token && read('invitations', {})[token];
  const currentInvitation = () => {
    const value = storedInvitation() || exampleInvites[token];
    return value && Object.hasOwn(VideoDesk.representatives(), value.repId) ? value : null;
  };
  let invitation = currentInvitation();
  let accountId = read('active-doctor', '');
  const legacyAccountId = accountId;
  let selectedRep = '';
  let invitedSample;

  const account = () => read('doctors', {})[accountId];
  const canUse = () => Boolean(account()?.phoneAuthorizedAt && account().enabled && !account().closedAt);
  const guestRepId = () => invitation?.repId || primaryRep;
  const representative = (id = canUse() ? selectedRep : guestRepId()) => ({
    ...contacts[id], ...VideoDesk.representatives()[id], id
  });
  const reps = () => (account()?.reps || []).map(representative).sort((a, b) =>
    (account().linkedAt?.[b.id] || '').localeCompare(account().linkedAt?.[a.id] || ''));
  const notice = () => token && !currentInvitation() ? '邀请链接已失效，请联系代表重新发送。' : '';

  function applyInvitation() {
    if (!canUse()) return '';
    const targeted = invitation?.repId;
    const current = account();
    const hasSampleReps = sampleMode || (!token && current.registrationSource === 'demo');
    const ids = targeted ? [targeted] : hasSampleReps ? Object.keys(contacts) : current.reps.length ? [] : [primaryRep];
    const newLinks = ids.filter(id => !current.reps.includes(id));
    if (newLinks.length) {
      const linkedAt = hasSampleReps && current.created ? current.created : new Date().toISOString();
      update('doctors', {}, doctors => ({
        ...doctors, [accountId]: {
          ...doctors[accountId], reps: [...current.reps, ...newLinks],
          linkedAt: { ...current.linkedAt, ...Object.fromEntries(newLinks.map(id => [id, linkedAt])) }
        }
      }));
    }
    if (targeted && storedInvitation() && !storedInvitation().doctorId) {
      update('invitations', {}, links => ({ ...links, [token]: { ...links[token], doctorId: accountId } }));
    }
    selectedRep = targeted || reps()[0]?.id || '';
    if (token || sampleMode) {
      const url = new URL(location.href);
      url.searchParams.delete('invite');
      url.searchParams.delete('demo');
      history.replaceState(history.state, '', url);
    }
    const invitedVideoId = invitation?.videoId || '';
    if (targeted && invitedVideoId.startsWith(`sample-${targeted}-`)) {
      invitedSample = VideoDesk.videos(targeted, { includeSamples: true }).find(video => video.id === invitedVideoId);
    }
    const defaultTopic = targeted === primaryRep && defaultTopics.find(video => video.id === invitedVideoId);
    const videoId = defaultTopic
      ? playlist(primaryRep).find(video => VideoDesk.sameSource(video.clip, defaultTopic.clip))?.id || invitedVideoId
      : invitedVideoId;
    invitation = null;
    return videoId;
  }

  function authorizePhone(phone) {
    if (!/^1[0-9]{10}$/.test(phone)) throw new Error('请输入 11 位手机号。');
    invitation = currentInvitation();
    if (token && !invitation) throw new Error('邀请链接已失效，请使用代表发来的新链接。');
    const doctors = read('doctors', {});
    const matched = Object.values(doctors).find(item => !item.closedAt && (item.phone || item.mobile) === phone);
    const legacy = doctors[legacyAccountId];
    const existing = matched || (legacy && !legacy.closedAt && !legacy.phoneAuthorizedAt && !legacy.phone && !legacy.mobile ? legacy : null);
    if (existing && !existing.enabled) throw new Error('账号已停用，请联系工作人员。');
    const now = new Date().toISOString();
    const id = existing?.id || 'DR-' + uid().slice(0, 16).toUpperCase();
    update('doctors', {}, latest => ({
      ...latest, [id]: {
        ...(existing || { id, created: now, enabled: true, reps: [], linkedAt: {}, registrationSource: invitation ? 'invite' : 'demo',
          ...(invitation ? { registrationRepId: invitation.repId } : {}) }),
        phone, phoneAuthorizedAt: now
      }
    }));
    accountId = id;
    write('active-doctor', id);
    return applyInvitation();
  }

  function select(id) {
    if (!canUse() || !account()?.reps.includes(id)) return false;
    selectedRep = id;
    return true;
  }

  function playlist(repId) {
    const sample = invitedSample?.repId === repId ? invitedSample : null;
    const cloud = VideoDesk.cloudPlaylist(repId, 'doctor');
    if (cloud) {
      const related = [...(sample ? [sample] : []), ...VideoDesk.localVideos(repId)];
      const featured = cloud.map(video => related.find(item => VideoDesk.sameSource(item.clip, video.clip)) || video);
      const ids = new Set(featured.map(video => video.id));
      return [...featured, ...related.filter(video => !ids.has(video.id))];
    }
    const delivered = VideoDesk.videos(repId);
    if (sample) delivered.unshift(sample);
    const welcome = (sample?.isIntroduction ? sample : delivered.find(video => video.id === welcomeId))
      || delivered.find(video => video.isIntroduction) || defaultWelcome;
    const topics = defaultTopics.map(topic => {
      const match = delivered.find(video => video.clip.src === topic.clip.src);
      if (!match) return topic;
      return match.id === 'ready-' + secondaryRep ? { ...match, title: topic.title } : match;
    });
    const featured = [welcome, ...topics];
    const featuredIds = new Set(featured.map(video => video.id));
    return [...featured, ...delivered.filter(video => !featuredIds.has(video.id))];
  }

  function videos() {
    const allowed = canUse();
    if (allowed && !selectedRep) return [];
    const items = allowed ? playlist(selectedRep) : playlist(guestRepId()).filter(video => video.isIntroduction).slice(0, 1);
    return items.map(video => ({
      ...video.clip, title: video.title,
      isIntroduction: video.isIntroduction, filingNumber: video.type === 'interaction' ? video.filingNumber : '', contactAt: video.contactAt
    }));
  }

  function track(type, details = {}) {
    if (!canUse() || !selectedRep) return;
    const event = { doctorId: accountId, repId: selectedRep, at: new Date().toISOString(), type, ...details };
    try { update('events', [], events => [...events, event]); } catch { /* Playback is still available. */ }
  }

  function closeAccount(history) {
    const doctor = account();
    if (doctor) {
      write('history:' + accountId, history);
      update('doctors', {}, doctors => ({ ...doctors, [accountId]: { ...doctor, closedAt: new Date().toISOString() } }));
    }
    write('active-doctor', '');
    accountId = '';
    selectedRep = '';
  }

  return { account, legacyAccountId, representative, reps, canUse, applyInvitation, authorizePhone, select, videos, track, closeAccount, notice };
})();
