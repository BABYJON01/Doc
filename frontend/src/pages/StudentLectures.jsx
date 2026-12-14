import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext';
import DashboardLayout from '../components/DashboardLayout';
import { LECTURE_TOPICS, topicTitle, loadLectures, effectiveVideoId, materialIcon } from '../data/lectures';

const StudentLectures = ({ user, onLogout }) => {
    const { lang, theme } = useApp();
    const [selectedVideo, setSelectedVideo] = useState(null);
    const [saved, setSaved] = useState({});
    useEffect(() => {
        loadLectures().then(setSaved).catch(err => console.error('Lectures load error:', err));
    }, []);
    const topics = LECTURE_TOPICS.map(t => ({
        id: t.id,
        title: topicTitle(t, lang),
        videoId: effectiveVideoId(t, saved[t.id]),
        notes: saved[t.id]?.notes || '',
        materials: saved[t.id]?.materials || [],
    }));
    // Always use dark styles for student dashboard because the background image is dark
    const isDark = true;

    return (
        <DashboardLayout role="student" user={user} onLogout={onLogout}>
            <div className="max-w-5xl mx-auto animate-[fadeInUp_0.4s_ease-out]">
                <div className="flex items-center gap-4 mb-8">
                    <div className="w-14 h-14 bg-rose-500/10 border border-rose-500/20 text-rose-500 rounded-2xl flex items-center justify-center text-2xl shadow-lg">
                        <i className="fa-solid fa-play-circle"></i>
                    </div>
                    <div>
                        <h2 className="text-2xl font-black text-white">
                            {{ ru: 'Онлайн лекции и материалы', uz: 'Onlayn Video Ma\'ruzalar', en: 'Online Video Lectures' }[lang] || 'Onlayn Video Ma\'ruzalar'}
                        </h2>
                        <p className="text-slate-400 text-sm mt-1">
                            {{ 
                                ru: 'Изучайте темы и просматривайте видеоуроки.', 
                                uz: 'Mavzularni o\'zlashtirish uchun biriktirilgan video va fayllarni ko\'ring.', 
                                en: 'Watch attached videos and files to master the topics.' 
                            }[lang] || 'Mavzularni o\'zlashtirish uchun biriktirilgan video va fayllarni ko\'ring.'}
                        </p>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
                    {topics.map((topic, index) => (
                        <div 
                            key={topic.id}
                            className={`group rounded-2xl border overflow-hidden transition-all duration-300 hover:-translate-y-1 shadow-lg ${
                                isDark 
                                    ? 'bg-slate-900/80 backdrop-blur-xl border-slate-700 hover:border-rose-500/50 hover:shadow-rose-500/10' 
                                    : 'bg-white border-slate-200 hover:border-rose-400 hover:shadow-rose-500/20'
                            }`}
                        >
                            <div className="relative aspect-video bg-slate-800 overflow-hidden cursor-pointer" onClick={() => setSelectedVideo(topic)}>
                                {/* Fake thumbnail using YouTube high res thumbnail format */}
                                <img 
                                    src={`https://img.youtube.com/vi/${topic.videoId}/maxresdefault.jpg`} 
                                    onError={(e) => { e.target.src = `https://img.youtube.com/vi/${topic.videoId}/hqdefault.jpg`; }}
                                    alt="Video thumbnail"
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 opacity-80 group-hover:opacity-100"
                                />
                                <div className="absolute inset-0 flex items-center justify-center">
                                    <div className="w-12 h-12 rounded-full bg-rose-600/90 text-white flex items-center justify-center text-lg shadow-xl shadow-rose-900/50 group-hover:scale-110 transition-transform">
                                        <i className="fa-solid fa-play ml-1"></i>
                                    </div>
                                </div>
                                <div className="absolute top-3 left-3 bg-slate-900/80 backdrop-blur-sm text-white text-[10px] font-bold px-2 py-1 rounded-md border border-slate-700">
                                    { { ru: 'Тема', uz: 'Mavzu', en: 'Topic' }[lang] || 'Mavzu' } {index + 1}
                                </div>
                            </div>
                            
                            <div className="p-4 cursor-pointer" onClick={() => setSelectedVideo(topic)}>
                                <h3 className={`font-bold text-sm leading-snug line-clamp-2 ${isDark ? 'text-slate-200 group-hover:text-white' : 'text-slate-800 group-hover:text-rose-600'} transition-colors`}>
                                    {topic.title}
                                </h3>
                                <p className="text-xs text-slate-500 mt-2 flex items-center gap-2">
                                    <i className="fa-solid fa-tv"></i> { { ru: 'Видеоурок', uz: 'Video darslik', en: 'Video lesson' }[lang] || 'Video darslik' }
                                    {topic.materials.length > 0 && <span className="ml-2 text-blue-400"><i className="fa-solid fa-paperclip mr-1"></i>{topic.materials.length}</span>}
                                </p>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* Video Player Modal */}
            {selectedVideo && createPortal(
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md animate-[fadeIn_0.2s_ease-out]">
                    <div className="w-full max-w-5xl flex flex-col items-end">
                        <button 
                            onClick={() => setSelectedVideo(null)} 
                            className="mb-4 w-10 h-10 rounded-full bg-slate-800 text-slate-300 hover:bg-rose-600 hover:text-white flex items-center justify-center transition-colors shadow-lg border border-slate-700"
                        >
                            <i className="fa-solid fa-xmark text-xl"></i>
                        </button>
                        
                        <div className="w-full bg-black rounded-2xl overflow-hidden shadow-2xl border border-slate-800 aspect-video relative">
                            <iframe 
                                width="100%" 
                                height="100%" 
                                src={`https://www.youtube.com/embed/${selectedVideo.videoId}?autoplay=1`} 
                                title="YouTube video player" 
                                frameBorder="0" 
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" 
                                allowFullScreen
                                className="absolute inset-0"
                            ></iframe>
                        </div>
                        <div className="w-full mt-4 bg-slate-900 p-5 rounded-2xl border border-slate-800 text-white">
                            <h2 className="text-xl font-bold">{selectedVideo.title}</h2>
                            {selectedVideo.notes && (
                                <p className="text-sm text-slate-300 mt-3 whitespace-pre-line">{selectedVideo.notes}</p>
                            )}
                            {selectedVideo.materials.length > 0 && (
                                <div className="mt-4">
                                    <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mb-2">{ { ru: 'Материалы', uz: 'Materiallar', en: 'Materials' }[lang] || 'Materiallar' }</p>
                                    <ul className="space-y-2">
                                        {selectedVideo.materials.map((m, i) => (
                                            <li key={i}>
                                                <a href={m.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-200">
                                                    <i className={`fa-solid ${materialIcon(m.url)}`}></i>
                                                    <span className="flex-1 truncate">{m.title}</span>
                                                    <i className="fa-solid fa-arrow-up-right-from-square text-slate-500 text-xs"></i>
                                                </a>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </DashboardLayout>
    );
};

export default StudentLectures;
