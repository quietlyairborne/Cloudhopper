/**
 * 国际化与双语切换模块（src/i18n.js）
 * 支持中文（默认）与英文界面热切换，并持久化至 localStorage。
 */

const STORAGE_KEY = 'cloudhopper.lang';

const DICT = {
  zh: {
    pageTitle: '云跃飞行 Cloudhopper — WebGL 3D 飞行模拟器',
    loading: '正在程序化生成海岛地形…',
    eyebrow: '轻量级 WEBGL 3D 飞行模拟器 · V2.0 离线版',
    title: '云跃飞行',
    titleSub: 'Cloudhopper',
    tagline: '从山谷跑道滑跑起飞，依次穿越环岛 10 个金色航标环，最终平稳降落回机场跑道。',
    sectionAircraft: '选择机型（影响真实气动参数）',
    sectionEnv: '环境氛围（实时光照与雾效）',
    btnRunway: '从跑道滑跑起飞',
    btnAir: '空中巡航直接开始',
    ctrlPitch: '俯冲 / 拉升机头',
    ctrlRoll: '左倾 / 右倾（地面转向）',
    ctrlThrottle: '加大 / 减小油门',
    ctrlRudder: '方向舵左 / 右偏航',
    ctrlBrake: '起落架刹车',
    ctrlCamera: '切换视角 / 环境 / 机型',
    fineprintPrefix: '推荐键盘操作 ·',
    fineprintHelp: '完整按键帮助',
    fineprintMute: '静音',
    fineprintLang: '中/英切换',

    // 机型
    plane_trainer_name: '云雀教练机',
    plane_trainer_tag: '均衡 · 螺旋桨',
    plane_jet_name: '雷鹰喷气机',
    plane_jet_tag: '高速 · 高机动',
    plane_glider_name: '晨风滑翔机',
    plane_glider_tag: '长翼 · 高升阻',

    // 环境
    env_day: '晴朗白昼',
    env_sunset: '黄昏日落',
    env_fog: '晨雾挑战',

    // HUD
    rings: '金环进度',
    time: '当前用时',
    best: '最佳纪录',
    keysHint: 'H 帮助 · C 视角 · T 环境 · V 机型 · N 雷达 · G 遥测 · L 中/英',
    spd: '空速',
    alt: '海拔',
    agl: '离地',
    vs: '升率',
    g: '过载',
    thr: '油门',
    viewChase: '追尾视角',
    viewCockpit: '驾驶舱',
    assistOn: '辅助开启',
    assistOff: '特技模式',
    warnStall: '失速告警 STALL',
    warnPullup: '拉起告警 PULL UP',
    radarTitle: '航图雷达',
    teleTitle: '实时气动遥测',
    teleAoa: '攻角 α',
    teleCl: '升力系数',
    teleLift: '升力加速度',
    teleDrag: '阻力加速度',
    teleFps: '渲染帧率',
    runwayLabel: '跑道',

    // Toast 与消息
    toastSoundOff: '音效已关闭',
    toastSoundOn: '音效已开启',
    toastViewCockpit: '已切换：第一人称驾驶舱视角',
    toastViewChase: '已切换：第三人称追尾视角',
    toastPitchInv: '俯仰反转已开启：W = 拉升机头',
    toastPitchNorm: '俯仰正常模式：W = 俯冲压头',
    toastAssistOn: '飞行辅助已开启（自动限角改平）',
    toastAssistOff: '飞行辅助已关闭：解锁全姿态特技滚筒！',
    toastEnv: '环境已切换：{name}',
    toastPlane: '机型已切换：{name}',
    toastRadarOn: '航图雷达已显示',
    toastRadarOff: '航图雷达已隐藏',
    toastTeleOn: '气动遥测面板已显示',
    toastTeleOff: '气动遥测面板已隐藏',
    toastLang: '语言已切换：简体中文',

    msgTakeoffTitle: '准备滑跑起飞',
    msgTakeoffSub: '按住 R 推满油门，空速达到约 110 km/h 时按住 S 拉起机头离地。',
    msgAirTitle: '穿越金色航标环',
    msgAirSub: '跟随金色目标指示器与右上角雷达，按 A/D 压坡转弯，T 切黄昏/雾天，V 切机型。',
    msgPausedTitle: '飞行已暂停',
    msgPausedSub: '按 P 继续 · Enter 重新开始 · Backspace 返回主菜单',
    msgAirborneTitle: '成功离地起飞！',
    msgAirborneSub: '保持爬升，跟随金色菱形标记飞向第一个金环。',
    msgCourseDoneTitle: '全部金环穿越完成！',
    msgCourseDoneSub: '总用时 {time}{record}，请沿雷达引导返航并平稳降落跑道。',
    recordTag: '（新纪录！）',
    msgMissionDoneTitle: '任务圆满完成！',
    msgMissionDoneSub: '{quality}！航线总用时 {time}。',
    msgCrashTitle: '飞行器坠毁！',
    msgCrashSub: '{reason}。按 Enter 键立即重新挑战。',
    landingButter: '教科书级丝滑接地',
    landingNice: '平稳安全着陆',
    landingFirm: '重着陆（安全停稳）',
    landingSink: '接地垂直下沉率 {sink} m/s',
    landingOffAirport: '野外迫降成功，化险为夷！',

    crashWater: '飞机坠入海面',
    crashHill: '机身撞击陡峭山坡',
    crashHard: '接地垂直速度过大，起落架损毁',
    crashWing: '机翼倾斜角过大导致翼尖触地',
    crashAngle: '接地俯仰姿态异常导致失控',
    crashRough: '滑跑冲入崎岖非铺装地形',

    // 帮助面板
    helpControlsTitle: '完整操作指南',
    helpTipsTitle: '飞行与降落技巧',
    helpClose: '点击空白处或按 H 键关闭帮助',
    h_ws: '俯冲压头 / 拉升机头（兼容 ↑ ↓ 方向键）',
    h_ad: '左倾 / 右倾滚转（兼容 ← →），地面滑跑时控制转向',
    h_qe: '方向舵左偏 / 右偏航',
    h_rf: '加大 / 减小发动机油门',
    h_space: '起落架机轮刹车',
    h_c: '切换第三人称追尾视角 / 第一人称驾驶舱视角',
    h_t: '实时切换昼夜与天气环境（晴朗白昼 / 黄昏日落 / 晨雾挑战）',
    h_v: '切换机型预设（云雀教练机 / 雷鹰喷气机 / 晨风滑翔机）',
    h_n: '显示或隐藏右上角实时航图雷达小地图',
    h_g: '显示或隐藏左上角实时空气动力学遥测面板',
    h_x: '开启 / 关闭新手飞行辅助（关闭后可做 360° 滚筒特技）',
    h_i: '反转俯仰操纵（W 键拉升）',
    h_l: '中 / 英文界面实时切换',
    h_pm: 'P 暂停 · Enter 重开 · Backspace 菜单 · M 静音',
    tip1: '跑道起飞：长按 R 推至 100% 油门，待空速超过 110 km/h（滑翔机约 85 km/h）后轻按 S 抬轮离地。',
    tip2: '协调转弯：轻按 A/D 使机翼倾斜压坡，同时轻微拉杆 S 即可完成平稳盘旋。',
    tip3: '防止失速：空速过低或攻角 α 超过 17.2° 会触发失速告警，此时应推杆压头加速恢复升力。',
    tip4: '安全着陆：借助雷达对准跑道中线，提前收油门减速，保持双翼水平且下沉率小于 5 m/s 轻柔接地。',
  },

  en: {
    pageTitle: 'Cloudhopper — WebGL 3D Flight Simulator',
    loading: 'Generating procedural island…',
    eyebrow: 'LIGHTWEIGHT WEBGL 3D FLIGHT SIMULATOR · V2.0 OFFLINE',
    title: 'Cloudhopper',
    titleSub: '云跃飞行',
    tagline: 'Take off from the valley runway, thread 10 gold rings around the island, then land safely back on the runway.',
    sectionAircraft: 'Select Aircraft (Real Flight Physics)',
    sectionEnv: 'Atmosphere & Weather (Live Shaders)',
    btnRunway: 'Take off from the runway',
    btnAir: 'Start in the air',
    ctrlPitch: 'Nose down / up',
    ctrlRoll: 'Roll left / right (ground steer)',
    ctrlThrottle: 'Throttle up / down',
    ctrlRudder: 'Rudder left / right',
    ctrlBrake: 'Wheel brakes',
    ctrlCamera: 'Camera / Weather / Aircraft',
    fineprintPrefix: 'Best with keyboard ·',
    fineprintHelp: 'all controls',
    fineprintMute: 'sound',
    fineprintLang: '中文/EN',

    plane_trainer_name: 'Cloudhopper Trainer',
    plane_trainer_tag: 'Balanced · Prop',
    plane_jet_name: 'Thunderhawk Jet',
    plane_jet_tag: 'High Speed · Agile',
    plane_glider_name: 'Zephyr Glider',
    plane_glider_tag: 'Long Wing · High Lift',

    env_day: 'Clear Day',
    env_sunset: 'Golden Sunset',
    env_fog: 'Misty Morning',

    rings: 'RINGS',
    time: 'TIME',
    best: 'BEST',
    keysHint: 'H help · C cam · T env · V plane · N radar · G aero · L 中文',
    spd: 'SPD',
    alt: 'ALT',
    agl: 'AGL',
    vs: 'V/S',
    g: 'G',
    thr: 'THR',
    viewChase: 'CHASE',
    viewCockpit: 'COCKPIT',
    assistOn: 'ASSIST',
    assistOff: 'ACROBAT',
    warnStall: 'STALL',
    warnPullup: 'PULL UP',
    radarTitle: 'RADAR MAP',
    teleTitle: 'AERO TELEMETRY',
    teleAoa: 'AoA α',
    teleCl: 'Lift C_L',
    teleLift: 'Lift Acc',
    teleDrag: 'Drag Acc',
    teleFps: 'Frame Rate',
    runwayLabel: 'RUNWAY',

    toastSoundOff: 'Sound off',
    toastSoundOn: 'Sound on',
    toastViewCockpit: 'Cockpit view',
    toastViewChase: 'Chase view',
    toastPitchInv: 'Pitch inverted: W = nose up',
    toastPitchNorm: 'Pitch normal: W = nose down',
    toastAssistOn: 'Flight assist on',
    toastAssistOff: 'Flight assist off: full aerobatics!',
    toastEnv: 'Environment: {name}',
    toastPlane: 'Aircraft: {name}',
    toastRadarOn: 'Radar minimap shown',
    toastRadarOff: 'Radar minimap hidden',
    toastTeleOn: 'Aero telemetry shown',
    toastTeleOff: 'Aero telemetry hidden',
    toastLang: 'Language: English',

    msgTakeoffTitle: 'Ready for takeoff',
    msgTakeoffSub: 'Hold R for full throttle. At ~110 km/h, hold S to lift off.',
    msgAirTitle: 'Fly through the gold rings',
    msgAirSub: 'Follow the gold marker & radar. Press T for sunset/fog, V to swap aircraft.',
    msgPausedTitle: 'Paused',
    msgPausedSub: 'P to resume · Enter to restart · Backspace for menu',
    msgAirborneTitle: 'Airborne!',
    msgAirborneSub: 'Follow the gold marker to the first ring.',
    msgCourseDoneTitle: 'Course complete!',
    msgCourseDoneSub: 'Time {time}{record}. Follow the radar back to land on the runway.',
    recordTag: ' (new best!)',
    msgMissionDoneTitle: 'Mission complete!',
    msgMissionDoneSub: '{quality}! Course time {time}.',
    msgCrashTitle: 'Crashed!',
    msgCrashSub: '{reason}. Press Enter to try again.',
    landingButter: 'Butter-smooth landing',
    landingNice: 'Nice landing',
    landingFirm: 'Firm landing',
    landingSink: 'Sink rate {sink} m/s',
    landingOffAirport: 'An off-airport landing. Nice save!',

    crashWater: 'You ditched in the water',
    crashHill: 'You flew into the side of a hill',
    crashHard: 'You hit the ground too hard',
    crashWing: 'A wingtip hit the ground',
    crashAngle: 'You hit the ground at a bad angle',
    crashRough: 'You rolled into rough terrain',

    helpControlsTitle: 'Controls',
    helpTipsTitle: 'Flying Tips',
    helpClose: 'Click anywhere or press H to close',
    h_ws: 'Nose down / nose up (also ↑ ↓)',
    h_ad: 'Roll left / right (also ← →), steer on ground',
    h_qe: 'Rudder left / right',
    h_rf: 'Throttle up / down',
    h_space: 'Wheel brakes',
    h_c: 'Chase / cockpit camera',
    h_t: 'Cycle environment (Clear Day / Golden Sunset / Misty Morning)',
    h_v: 'Cycle aircraft preset (Trainer / Sport Jet / Motor Glider)',
    h_n: 'Toggle real-time terrain radar minimap',
    h_g: 'Toggle live aerodynamics telemetry panel',
    h_x: 'Flight assist on / off (off = barrel rolls allowed)',
    h_i: 'Invert pitch (W = nose up)',
    h_l: 'Switch Chinese / English UI',
    h_pm: 'P Pause · Enter Restart · Backspace Menu · M Mute',
    tip1: 'On the runway, hold R for full throttle. Pull back S around 110 km/h to lift off.',
    tip2: 'To turn, bank with A/D and gently pull back S.',
    tip3: 'Keep angle of attack below 17.2° and speed above 100 km/h to avoid stalls.',
    tip4: 'Use the radar minimap to align with the runway, cut throttle, and touch down wings level.',
  },
};

let currentLang = 'zh';
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'zh' || saved === 'en') currentLang = saved;
} catch {
  // 隐私模式下忽略 localStorage 错误
}

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  if (lang !== 'zh' && lang !== 'en') return currentLang;
  currentLang = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // 忽略存储异常
  }
  applyDomTranslations();
  return currentLang;
}

export function toggleLang() {
  return setLang(currentLang === 'zh' ? 'en' : 'zh');
}

export function t(key, vars = null) {
  const table = DICT[currentLang] || DICT.zh;
  let text = table[key] ?? DICT.zh[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

export function applyDomTranslations() {
  document.documentElement.lang = currentLang === 'zh' ? 'zh-CN' : 'en';
  document.title = t('pageTitle');
  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.dataset.i18n;
    if (key) node.textContent = t(key);
  });
  const langBtn = document.getElementById('lang-toggle');
  if (langBtn) langBtn.textContent = currentLang === 'zh' ? 'EN / 中文' : '中文 / EN';
}
