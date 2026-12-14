// O'quv rejasidagi 8 ta ma'ruza mavzusi — o'qituvchi va talaba sahifalari uchun umumiy ro'yxat.
// O'qituvchi qo'shgan video, fayl va izohlar Firestore'dagi `lectures/topic-{id}` hujjatida saqlanadi.
import { db, storage } from '../firebase';
import { collection, doc, getDocs, setDoc, serverTimestamp } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';

export const LECTURE_TOPICS = [
    { id: 1, videoId: "EuCYMa1JwHw",
      uz: "Tayanch-harakat apparati sinishlari, Transport immobilizatsiya, Gips texnikasi",
      ru: "Переломы опорно-двигательного аппарата, иммобилизация, гипсовая техника",
      en: "Musculoskeletal fractures, transport immobilization, plaster technique" },
    { id: 2, videoId: "9mtKZlf6O9k",
      uz: "Ko'krak qafasi va yelka kamari shikastlanishlari. Yelka suyagi chiqishlari",
      ru: "Травмы грудной клетки. Вывихи плеча",
      en: "Chest and shoulder girdle injuries. Shoulder dislocations" },
    { id: 3, videoId: "ERUvPf2I3Jo",
      uz: "Chanoq va umurtqa pog‘onasi shikastlanishlari. Shkolnikov anesteziyasi",
      ru: "Травмы таза и позвоночника. Анестезия по Школьникову",
      en: "Pelvic and spinal injuries. Shkolnikov anesthesia" },
    { id: 4, videoId: "asG7joCxBG8",
      uz: "Politravma va shok bilan kechuvchi jarohatlar. Reanimatsion yordam",
      ru: "Политравма и травмы с шоком. Реанимация",
      en: "Polytrauma and shock injuries. Resuscitation" },
    { id: 5, videoId: "x4AEKDCGHpA",
      uz: "Suyak va bo'g'im yiringli xastaliklari (Osteomiyelit)",
      ru: "Гнойные заболевания костей и суставов (Остеомиелит)",
      en: "Purulent diseases of bones and joints (Osteomyelitis)" },
    { id: 6, videoId: "D1O9z6WJ1iQ",
      uz: "Kuyish kasalligi va sovuq urishi. Klinik yordam tamoyillari",
      ru: "Ожоговая болезнь и обморожение. Клиническая помощь",
      en: "Burn disease and frostbite. Principles of clinical care" },
    { id: 7, videoId: "Loc2KPwul9U",
      uz: "Bosh miya yopiq va ochiq jarohatlari",
      ru: "Закрытые и открытые травмы головного мозга",
      en: "Closed and open brain injuries" },
    { id: 8, videoId: "EmmSJxAWVKM",
      uz: "Qon ketish turlari va qon to'xtatish (Jgut qo'yish) usullari",
      ru: "Виды кровотечений и методы остановки (наложение жгута)",
      en: "Types of bleeding and methods of stopping (tourniquet application)" },
];

export const topicTitle = (topic, lang) => topic[lang] || topic.uz;

// YouTube havolasidan video ID ni ajratish (watch?v=, youtu.be/, embed/, shorts/ yoki toza ID)
export const parseYoutubeId = (input) => {
    const value = (input || '').trim();
    if (!value) return null;
    if (/^[\w-]{11}$/.test(value)) return value;
    const match = value.match(/(?:youtu\.be\/|v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/);
    return match ? match[1] : null;
};

const docId = (topicId) => `topic-${topicId}`;

// Barcha mavzular bo'yicha saqlangan ma'lumotlar: { [topicId]: { videoUrl, notes, materials } }
export const loadLectures = async () => {
    const snap = await getDocs(collection(db, 'lectures'));
    const result = {};
    snap.forEach(d => {
        const id = Number(d.id.replace('topic-', ''));
        if (id) result[id] = d.data();
    });
    return result;
};

export const saveLecture = async (topicId, data, user) => {
    const payload = {
        videoUrl: data.videoUrl || '',
        notes: data.notes || '',
        materials: (data.materials || []).filter(m => m.url),
        updatedAt: serverTimestamp(),
        updatedBy: user?.displayName || user?.email || "O'qituvchi",
    };
    await setDoc(doc(db, 'lectures', docId(topicId)), payload, { merge: true });
    return payload;
};

// Faylni Firebase Storage'ga yuklab, yuklab olish havolasini qaytaradi
export const uploadLectureFile = async (topicId, file) => {
    const safeName = file.name.replace(/[^\w.\-]+/g, '_');
    const fileRef = ref(storage, `lectures/${docId(topicId)}/${Date.now()}_${safeName}`);
    await uploadBytes(fileRef, file);
    return getDownloadURL(fileRef);
};

// Mavzu uchun ko'rsatiladigan video ID: o'qituvchi qo'ygani bo'lsa o'sha, bo'lmasa standart
export const effectiveVideoId = (topic, saved) => parseYoutubeId(saved?.videoUrl) || topic.videoId;

export const materialIcon = (url = '') => {
    const u = url.toLowerCase().split('?')[0];
    if (u.endsWith('.pdf')) return 'fa-file-pdf text-rose-400';
    if (u.endsWith('.doc') || u.endsWith('.docx')) return 'fa-file-word text-blue-400';
    if (u.endsWith('.ppt') || u.endsWith('.pptx')) return 'fa-file-powerpoint text-orange-400';
    if (/\.(png|jpe?g|gif|webp)$/.test(u)) return 'fa-file-image text-emerald-400';
    return 'fa-link text-sky-400';
};
