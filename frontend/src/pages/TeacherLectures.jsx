import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext';
import DashboardLayout from '../components/DashboardLayout';
import {
    LECTURE_TOPICS, topicTitle, parseYoutubeId, loadLectures, saveLecture,
    uploadLectureFile, materialIcon
} from '../data/lectures';

const L = (lang, uz, ru, en) => ({ uz, ru, en }[lang] || uz);

const TeacherLectures = ({ user, onLogout }) => {
    const { lang } = useApp();
    const [saved, setSaved] = useState({});
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [openTopic, setOpenTopic] = useState(null);

    // Tahrirlash formasi
    const [videoUrl, setVideoUrl] = useState('');
    const [notes, setNotes] = useState('');
    const [materials, setMaterials] = useState([]);
    const [newTitle, setNewTitle] = useState('');
    const [newUrl, setNewUrl] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [isUploadingFile, setIsUploadingFile] = useState(false);
    const [message, setMessage] = useState(null); // { type: 'ok' | 'error', text }

    useEffect(() => {
        loadLectures()
            .then(setSaved)
            .catch(err => {
                console.error('Lectures load error:', err);
                setLoadError(err.message);
            })
            .finally(() => setLoading(false));
    }, []);

    const openEditor = (topic) => {
        const data = saved[topic.id] || {};
        setOpenTopic(topic);
        setVideoUrl(data.videoUrl || '');
        setNotes(data.notes || '');
        setMaterials(data.materials || []);
        setNewTitle('');
        setNewUrl('');
        setMessage(null);
    };

    const addLink = () => {
        const url = newUrl.trim();
        if (!url) return;
        const fullUrl = /^https?:\/\//i.test(url) ? url : `https://${url}`;
        setMaterials(prev => [...prev, { title: newTitle.trim() || fullUrl, url: fullUrl, type: 'link' }]);
        setNewTitle('');
        setNewUrl('');
    };

    const handleFileUpload = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        if (file.size > 25 * 1024 * 1024) {
            setMessage({ type: 'error', text: L(lang, 'Fayl 25 MB dan katta. Uni Google Drive\'ga yuklab, havolasini qo\'shing.', 'Файл больше 25 МБ. Загрузите его в Google Drive и добавьте ссылку.', 'File is larger than 25 MB. Upload it to Google Drive and add the link.') });
            return;
        }
        setIsUploadingFile(true);
        setMessage(null);
        try {
            const url = await uploadLectureFile(openTopic.id, file);
            setMaterials(prev => [...prev, { title: file.name, url, type: 'file' }]);
        } catch (err) {
            console.error('File upload error:', err);
            setMessage({ type: 'error', text: L(lang,
                `Fayl yuklanmadi (${err.code || err.message}). Faylni Google Drive'ga yuklab, havolasini "Havola qo'shish" orqali kiriting.`,
                `Файл не загружен (${err.code || err.message}). Загрузите его в Google Drive и добавьте ссылку.`,
                `File upload failed (${err.code || err.message}). Upload it to Google Drive and add the link instead.`) });
        } finally {
            setIsUploadingFile(false);
        }
    };

    const handleSave = async () => {
        if (videoUrl.trim() && !parseYoutubeId(videoUrl)) {
            setMessage({ type: 'error', text: L(lang, 'YouTube havolasi noto\'g\'ri. Masalan: https://youtu.be/XXXXXXXXXXX', 'Неверная ссылка YouTube. Пример: https://youtu.be/XXXXXXXXXXX', 'Invalid YouTube link. Example: https://youtu.be/XXXXXXXXXXX') });
            return;
        }
        setIsSaving(true);
        setMessage(null);
        try {
            const payload = await saveLecture(openTopic.id, { videoUrl: videoUrl.trim(), notes, materials }, user);
            setSaved(prev => ({ ...prev, [openTopic.id]: payload }));
            setMessage({ type: 'ok', text: L(lang, 'Saqlandi! Talabalar endi bu materiallarni ko\'radi.', 'Сохранено! Студенты теперь видят эти материалы.', 'Saved! Students can now see these materials.') });
        } catch (err) {
            console.error('Lecture save error:', err);
            setMessage({ type: 'error', text: L(lang, 'Saqlashda xatolik: ', 'Ошибка сохранения: ', 'Save error: ') + (err.code || err.message) });
        } finally {
            setIsSaving(false);
        }
    };

    const previewId = parseYoutubeId(videoUrl) || openTopic?.videoId;

    return (
        <DashboardLayout role="teacher" user={user} onLogout={onLogout}>
            <div className="max-w-5xl mx-auto animate-[fadeInUp_0.4s_ease-out]">
                <div className="flex items-center gap-4 mb-8">
                    <div className="w-14 h-14 bg-blue-500/10 border border-blue-500/20 text-blue-500 rounded-2xl flex items-center justify-center text-2xl shadow-lg">
                        <i className="fa-solid fa-folder-open"></i>
                    </div>
                    <div>
                        <h2 className="text-2xl font-black text-white">{L(lang, "O'quv rejasidagi mavzular (Ma'ruzalar)", 'Темы по учебному плану (Лекции)', 'Syllabus Topics (Lectures)')}</h2>
                        <p className="text-slate-400 text-sm mt-1">
                            {L(lang, "Mavzuni tanlang: video, fayl va izoh qo'shing — talabalar ularni \"Ma'ruzalar\" bo'limida ko'radi.", 'Выберите тему: добавьте видео, файлы и заметки — студенты увидят их в разделе «Лекции».', 'Pick a topic: add a video, files and notes — students will see them in "Lectures".')}
                        </p>
                    </div>
                </div>

                {loadError && (
                    <div className="mb-6 p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl text-amber-300 text-sm">
                        <i className="fa-solid fa-triangle-exclamation mr-2"></i>
                        {L(lang, "Saqlangan materiallarni yuklab bo'lmadi: ", 'Не удалось загрузить материалы: ', 'Could not load saved materials: ')}{loadError}
                    </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {LECTURE_TOPICS.map((topic) => {
                        const data = saved[topic.id];
                        const count = data?.materials?.length || 0;
                        const hasCustomVideo = !!parseYoutubeId(data?.videoUrl);
                        return (
                            <button
                                key={topic.id}
                                onClick={() => openEditor(topic)}
                                className="text-left p-5 rounded-2xl border transition-all group shadow-lg bg-slate-900/80 backdrop-blur-xl border-slate-700/50 hover:border-blue-500/50 hover:shadow-blue-500/10"
                            >
                                <div className="flex items-start gap-4">
                                    <div className="w-10 h-10 rounded-full flex shrink-0 items-center justify-center font-black text-slate-500 bg-slate-800 border border-slate-700 group-hover:bg-blue-500 group-hover:text-white transition-colors">
                                        {topic.id}
                                    </div>
                                    <div className="flex-1">
                                        <h3 className="font-bold text-sm leading-snug mb-3 text-slate-200 group-hover:text-white transition-colors">
                                            {topicTitle(topic, lang)}
                                        </h3>
                                        <div className="flex flex-wrap gap-2">
                                            <span className={`text-[10px] uppercase font-bold tracking-widest px-2 py-1 rounded border ${hasCustomVideo ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : 'bg-slate-800 text-slate-400 border-slate-700'}`}>
                                                <i className="fa-solid fa-video mr-1"></i>{hasCustomVideo ? L(lang, 'Video', 'Видео', 'Video') : L(lang, 'Namuna video', 'Пример видео', 'Sample video')}
                                            </span>
                                            <span className={`text-[10px] uppercase font-bold tracking-widest px-2 py-1 rounded border ${count ? 'bg-blue-500/10 text-blue-400 border-blue-500/20' : 'bg-slate-800 text-slate-500 border-slate-700'}`}>
                                                <i className="fa-solid fa-paperclip mr-1"></i>{loading ? '…' : count} {L(lang, 'material', 'материал', 'files')}
                                            </span>
                                            <span className="text-[10px] uppercase font-bold tracking-widest px-2 py-1 rounded bg-slate-800 text-slate-400 border border-slate-700 group-hover:bg-blue-500/20 group-hover:text-blue-400 group-hover:border-blue-500/30 transition-all">
                                                {L(lang, 'Tahrirlash', 'Редактировать', 'Edit')} <i className="fa-solid fa-arrow-right ml-1"></i>
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Mavzu tahrirlash oynasi */}
            {openTopic && createPortal(
                <div className="fixed inset-0 z-[100] flex items-start sm:items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
                    <div className="w-full max-w-3xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl my-8">
                        <div className="flex items-start justify-between gap-4 p-5 border-b border-slate-800">
                            <div>
                                <p className="text-xs text-blue-400 font-bold uppercase tracking-widest mb-1">{L(lang, 'Mavzu', 'Тема', 'Topic')} {openTopic.id}</p>
                                <h3 className="text-lg font-black text-white leading-snug">{topicTitle(openTopic, lang)}</h3>
                            </div>
                            <button onClick={() => setOpenTopic(null)} className="w-9 h-9 shrink-0 rounded-full bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white flex items-center justify-center">
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>

                        <div className="p-5 space-y-6">
                            {/* Video */}
                            <section>
                                <h4 className="text-sm font-black text-white mb-2"><i className="fa-solid fa-video text-rose-400 mr-2"></i>{L(lang, 'Video ma\'ruza', 'Видеолекция', 'Video lecture')}</h4>
                                <div className="aspect-video rounded-xl overflow-hidden bg-black border border-slate-800 mb-3">
                                    {previewId && (
                                        <iframe
                                            key={previewId}
                                            className="w-full h-full"
                                            src={`https://www.youtube.com/embed/${previewId}`}
                                            title="YouTube video"
                                            frameBorder="0"
                                            allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                            allowFullScreen
                                        ></iframe>
                                    )}
                                </div>
                                <input
                                    value={videoUrl}
                                    onChange={e => setVideoUrl(e.target.value)}
                                    placeholder={L(lang, 'YouTube havolasi (bo\'sh qolsa namuna video ko\'rsatiladi)', 'Ссылка YouTube (если пусто — пример видео)', 'YouTube link (empty = sample video)')}
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-white text-sm placeholder-slate-600 focus:outline-none focus:border-blue-500"
                                />
                            </section>

                            {/* Materiallar */}
                            <section>
                                <h4 className="text-sm font-black text-white mb-2"><i className="fa-solid fa-paperclip text-blue-400 mr-2"></i>{L(lang, 'Fayllar va havolalar', 'Файлы и ссылки', 'Files and links')}</h4>
                                {materials.length === 0 ? (
                                    <p className="text-xs text-slate-500 mb-3">{L(lang, 'Hali material qo\'shilmagan.', 'Материалы ещё не добавлены.', 'No materials yet.')}</p>
                                ) : (
                                    <ul className="space-y-2 mb-3">
                                        {materials.map((m, i) => (
                                            <li key={i} className="flex items-center gap-3 bg-slate-800/80 border border-slate-700 rounded-xl px-3 py-2">
                                                <i className={`fa-solid ${materialIcon(m.url)}`}></i>
                                                <a href={m.url} target="_blank" rel="noreferrer" className="flex-1 text-sm text-slate-200 hover:text-white truncate">{m.title}</a>
                                                <button onClick={() => setMaterials(prev => prev.filter((_, j) => j !== i))} className="text-slate-500 hover:text-rose-400 px-1" title={L(lang, 'O\'chirish', 'Удалить', 'Remove')}>
                                                    <i className="fa-solid fa-trash"></i>
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.4fr_auto] gap-2 mb-2">
                                    <input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder={L(lang, 'Nomi (ixtiyoriy)', 'Название (необяз.)', 'Title (optional)')} className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-white text-sm placeholder-slate-600 focus:outline-none focus:border-blue-500" />
                                    <input value={newUrl} onChange={e => setNewUrl(e.target.value)} onKeyDown={e => e.key === 'Enter' && addLink()} placeholder={L(lang, 'Havola (Google Drive, sayt...)', 'Ссылка (Google Drive, сайт...)', 'Link (Google Drive, website...)')} className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-white text-sm placeholder-slate-600 focus:outline-none focus:border-blue-500" />
                                    <button onClick={addLink} disabled={!newUrl.trim()} className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-500 rounded-xl text-sm text-white font-bold">
                                        <i className="fa-solid fa-plus mr-1"></i>{L(lang, 'Havola qo\'shish', 'Добавить', 'Add link')}
                                    </button>
                                </div>
                                <label className={`w-full py-3 flex items-center justify-center gap-2 font-bold text-sm rounded-xl border-2 border-dashed transition-all ${isUploadingFile ? 'border-slate-600 text-slate-500 cursor-wait' : 'border-blue-600/60 text-blue-400 hover:bg-blue-500/10 cursor-pointer'}`}>
                                    {isUploadingFile
                                        ? <><i className="fa-solid fa-circle-notch fa-spin"></i>{L(lang, 'Yuklanmoqda...', 'Загрузка...', 'Uploading...')}</>
                                        : <><i className="fa-solid fa-cloud-arrow-up"></i>{L(lang, 'Fayl yuklash (PDF, Word, PowerPoint, rasm — 25 MB gacha)', 'Загрузить файл (PDF, Word, PowerPoint, фото — до 25 МБ)', 'Upload file (PDF, Word, PowerPoint, image — up to 25 MB)')}</>}
                                    <input type="file" className="hidden" disabled={isUploadingFile} accept=".pdf,.doc,.docx,.ppt,.pptx,image/*" onChange={handleFileUpload} />
                                </label>
                            </section>

                            {/* Izoh */}
                            <section>
                                <h4 className="text-sm font-black text-white mb-2"><i className="fa-solid fa-note-sticky text-amber-400 mr-2"></i>{L(lang, 'Talabalar uchun izoh', 'Заметка для студентов', 'Note for students')}</h4>
                                <textarea
                                    value={notes}
                                    onChange={e => setNotes(e.target.value)}
                                    rows={4}
                                    placeholder={L(lang, 'Masalan: asosiy tushunchalar, uyga vazifa, adabiyotlar...', 'Например: ключевые понятия, домашнее задание, литература...', 'E.g. key concepts, homework, reading list...')}
                                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-white text-sm placeholder-slate-600 focus:outline-none focus:border-blue-500 resize-y"
                                />
                            </section>

                            {message && (
                                <div className={`p-3 rounded-xl text-sm border ${message.type === 'ok' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>
                                    <i className={`fa-solid ${message.type === 'ok' ? 'fa-check-circle' : 'fa-triangle-exclamation'} mr-2`}></i>{message.text}
                                </div>
                            )}
                        </div>

                        <div className="flex gap-3 p-5 border-t border-slate-800">
                            <button onClick={() => setOpenTopic(null)} className="px-5 py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold text-sm">
                                {L(lang, 'Yopish', 'Закрыть', 'Close')}
                            </button>
                            <button onClick={handleSave} disabled={isSaving || isUploadingFile} className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 text-white rounded-xl font-black text-sm flex items-center justify-center gap-2">
                                {isSaving ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-floppy-disk"></i>}
                                {L(lang, 'Saqlash', 'Сохранить', 'Save')}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </DashboardLayout>
    );
};

export default TeacherLectures;
