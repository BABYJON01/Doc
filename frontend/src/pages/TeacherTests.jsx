import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext';
import DashboardLayout from '../components/DashboardLayout';
import { db } from '../firebase';
import { collection, addDoc, serverTimestamp, query, where, getDocs, deleteDoc, doc, updateDoc, orderBy, setDoc, getDocFromServer } from 'firebase/firestore';
import { extractTextFromFile } from '../services/aiService';
import { parseTestText } from '../utils/testParser';

// Hamma o'qituvchilarga ko'rinadigan umumiy baza (public/baza/baza5000.json)
const SHARED_BASE_URL = '/baza/baza5000.json';
const SHARED_BASE_VERSION = 1;

const TeacherTests = ({ user, onLogout }) => {
    const { t, lang, theme } = useApp();
    const [isUploading, setIsUploading] = useState(false);
    const [uploadResults, setUploadResults] = useState([]);
    const [progress, setProgress] = useState({ current: 0, total: 0 });
    
    // My Exams State
    const [myExams, setMyExams] = useState([]);
    const [isLoadingExams, setIsLoadingExams] = useState(true);
    const [selectedExam, setSelectedExam] = useState(null);
    const [showResultsExam, setShowResultsExam] = useState(null);
    const [examResultsData, setExamResultsData] = useState([]);
    const [isLoadingResults, setIsLoadingResults] = useState(false);

    const handleViewResults = async (exam) => {
        setShowResultsExam(exam);
        setIsLoadingResults(true);
        try {
            const leaderboardRef = collection(db, "exams", exam.id, "leaderboard");
            const q = query(leaderboardRef, orderBy("score", "desc"));
            const snap = await getDocs(q);
            const results = [];
            snap.forEach(doc => {
                results.push({ id: doc.id, ...doc.data() });
            });
            setExamResultsData(results);
        } catch (error) {
            console.error("Error fetching results:", error);
        } finally {
            setIsLoadingResults(false);
        }
    };

    const [loadError, setLoadError] = useState('');
    const [filter, setFilter] = useState('all'); // 'all' | 'shared' | 'mine'
    const [search, setSearch] = useState('');
    const [baseImport, setBaseImport] = useState(null); // { current, total } | { error } | null

    const isMine = (exam) => !!user && (exam.teacherId === user.uid || (user.email && exam.teacherName === user.email));

    // Umumiy baza Firestore'da yo'q bo'lsa — birinchi kirgan o'qituvchida avtomatik joylanadi
    const ensureSharedBase = async (existingIds) => {
        try {
            const res = await fetch(SHARED_BASE_URL);
            if (!res.ok) return false;
            const base = await res.json();
            const missing = base.parts.filter(p => !existingIds.has(p.id));
            if (missing.length === 0) return false;
            setBaseImport({ current: 0, total: missing.length });
            for (let i = 0; i < missing.length; i++) {
                const part = missing[i];
                // Serverdan tekshiramiz: bor bo'lsa qayta yozmaymiz (ochiq/yopiq holati va cheklov saqlanadi)
                const existing = await getDocFromServer(doc(db, 'exams', part.id));
                if (existing.exists()) { setBaseImport({ current: i + 1, total: missing.length }); continue; }
                await setDoc(doc(db, 'exams', part.id), {
                    teacherId: 'shared',
                    teacherName: 'Umumiy baza',
                    title: part.title,
                    createdAt: serverTimestamp(),
                    data: { success: true, tests: part.tests },
                    status: 'hidden',
                    shared: true,
                    baseVersion: SHARED_BASE_VERSION
                });
                setBaseImport({ current: i + 1, total: missing.length });
            }
            setBaseImport(null);
            return true;
        } catch (err) {
            console.error('Shared base import error:', err);
            setBaseImport({ error: err.code || err.message });
            return false;
        }
    };

    const fetchMyExams = async (allowImport = true) => {
        if (!user) return;
        setIsLoadingExams(true);
        setLoadError('');
        try {
            // Barcha o'qituvchilarning testlari — hamma o'qituvchiga ko'rinadi
            const snap = await getDocs(collection(db, 'exams'));
            const examsData = [];
            snap.forEach(docSnap => examsData.push({ id: docSnap.id, ...docSnap.data() }));
            examsData.sort((a, b) => {
                if (!!a.shared !== !!b.shared) return a.shared ? 1 : -1; // o'qituvchilar testlari tepada
                if (a.shared && b.shared) return a.id.localeCompare(b.id);
                return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
            });
            setMyExams(examsData);
            if (allowImport) {
                const imported = await ensureSharedBase(new Set(examsData.map(e => e.id)));
                if (imported) return fetchMyExams(false);
            }
        } catch (error) {
            console.error("Error fetching exams:", error);
            setLoadError(error.code || error.message);
        } finally {
            setIsLoadingExams(false);
        }
    };

    useEffect(() => {
        fetchMyExams();
    }, [user]);

    const [debugText, setDebugText] = useState(null);

    const handleBulkTestUpload = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        setIsUploading(true);
        setUploadResults([]);
        setDebugText(null);
        
        try {
            let testsArray = [];
            let parseInfo = { skipped: 0, assumedA: 0 };
            const fileNameLower = file.name.toLowerCase();

            if (fileNameLower.endsWith(".docx") || fileNameLower.endsWith(".pdf") || fileNameLower.endsWith(".pptx")) {
                const text = await extractTextFromFile(file);
                setDebugText(text); // Save raw text for debugging
                const parsed = parseTestText(text, file.name.replace(/\.(docx|pdf|pptx)$/i, ''));
                testsArray = parsed.tests.map(({ assumedA, topic, ...t }) => t);
                parseInfo = { skipped: parsed.skipped, assumedA: parsed.assumedA };
            } else {
                throw new Error("Faqat .docx, .pdf yoki .pptx fayllarni yuklashingiz mumkin.");
            }

            const totalTests = testsArray.length;
            if (totalTests === 0) throw new Error("Testlar ro'yxati bo'sh yoki format noto'g'ri!");

            const chunkSize = 500;
            const chunks = [];
            for (let i = 0; i < totalTests; i += chunkSize) {
                chunks.push(testsArray.slice(i, i + chunkSize));
            }

            setProgress({ current: 0, total: chunks.length });
            
            let successCount = 0;
            for (let i = 0; i < chunks.length; i++) {
                const chunk = chunks[i];
                const title = chunks.length === 1 ? file.name : `${file.name} (Qism ${i + 1}/${chunks.length})`;
                
                const payload = {
                    success: true,
                    tests: chunk
                };

                const docRef = await addDoc(collection(db, 'exams'), {
                    teacherId: user?.uid || 'unknown',
                    teacherName: user?.displayName || user?.email || "O'qituvchi",
                    teacherEmail: user?.email || '',
                    title: title,
                    createdAt: serverTimestamp(),
                    data: payload,
                    status: 'hidden'
                });

                const link = `${window.location.origin}/test?id=${docRef.id}`;
                setUploadResults(prev => [...prev, {
                    title: title,
                    link: link,
                    testsCount: chunk.length,
                    skipped: i === chunks.length - 1 ? parseInfo.skipped : 0,
                    assumedA: i === chunks.length - 1 ? parseInfo.assumedA : 0,
                    success: true
                }]);
                
                successCount += chunk.length;
                setProgress({ current: i + 1, total: chunks.length });
            }

            fetchMyExams(); // Refresh list after upload
            
        } catch (err) {
            console.error("Bulk upload error:", err);
            setUploadResults([{ title: file.name, success: false, error: err.message }]);
        } finally {
            setIsUploading(false);
            e.target.value = ''; // reset file input
        }
    };

    const handleDownloadDebug = () => {
        if (!debugText) return;
        const blob = new Blob([debugText], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = "mammoth_extracted_debug.txt";
        a.click();
    };

    const handleDeleteExam = async (examId, title) => {
        if (window.confirm({ ru: `Вы уверены, что хотите удалить "${title}"?`, uz: `Haqiqatan ham "${title}" nomli bazani o'chirmoqchimisiz?`, en: `Are you sure you want to delete "${title}"?` }[lang] || `Haqiqatan ham "${title}" nomli bazani o'chirmoqchimisiz?`)) {
            try {
                await deleteDoc(doc(db, 'exams', examId));
                setMyExams(prev => prev.filter(e => e.id !== examId));
            } catch (err) {
                console.error("Error deleting exam:", err);
                alert({ ru: 'Ошибка при удалении!', uz: 'O\'chirishda xatolik yuz berdi!', en: 'Error deleting!' }[lang] || "O'chirishda xatolik yuz berdi!");
            }
        }
    };

    const handleEditTitle = async (examId, currentTitle) => {
        const newTitle = window.prompt({ ru: 'Введите новое название:', uz: 'Yangi nomni kiriting:', en: 'Enter new title:' }[lang] || 'Yangi nomni kiriting:', currentTitle);
        if (newTitle && newTitle.trim() !== "" && newTitle !== currentTitle) {
            try {
                await updateDoc(doc(db, 'exams', examId), { title: newTitle.trim() });
                setMyExams(prev => prev.map(e => e.id === examId ? { ...e, title: newTitle.trim() } : e));
            } catch (err) {
                console.error("Error updating exam title:", err);
                alert({ ru: 'Ошибка при обновлении!', uz: 'Yangilashda xatolik!', en: 'Error updating!' }[lang] || "Yangilashda xatolik!");
            }
        }
    };

    const handleToggleStatus = async (examId, currentStatus, examTitle) => {
        const newStatus = currentStatus === 'published' ? 'hidden' : 'published';
        try {
            await updateDoc(doc(db, 'exams', examId), { status: newStatus });
            setMyExams(prev => prev.map(e => e.id === examId ? { ...e, status: newStatus } : e));
            
            if (newStatus === 'published') {
                await addDoc(collection(db, 'notifications'), {
                    title: { ru: "Новый тест открыт!", uz: "Yangi test ochildi!", en: "New test opened!" }[lang] || "Yangi test ochildi!",
                    desc: { ru: `Тест "${examTitle}" теперь доступен для студентов.`, uz: `O'qituvchi "${examTitle}" testiga ruxsat berdi.`, en: `Test "${examTitle}" is now available for students.` }[lang] || `O'qituvchi "${examTitle}" testiga ruxsat berdi.`,
                    type: 'upload',
                    targetRole: 'student',
                    createdAt: serverTimestamp()
                });
            }
        } catch (err) {
            console.error("Error updating exam status:", err);
            alert({ ru: 'Ошибка при изменении статуса!', uz: 'Holatni o\'zgartirishda xatolik yuz berdi!', en: 'Error changing status!' }[lang] || "Holatni o'zgartirishda xatolik yuz berdi!");
        }
    };

    const handleSetLimit = async (examId, currentLimit, totalTests) => {
        const input = window.prompt({ ru: `Введите количество вопросов для теста (Макс: ${totalTests}):`, uz: `Talabalarga beriladigan savollar sonini kiriting (Maksimal: ${totalTests}):`, en: `Enter the number of questions for the test (Max: ${totalTests}):` }[lang] || `Talabalarga beriladigan savollar sonini kiriting (Maksimal: ${totalTests}):`, currentLimit || totalTests);
        if (input !== null) {
            const limit = parseInt(input);
            if (!isNaN(limit) && limit > 0) {
                try {
                    await updateDoc(doc(db, 'exams', examId), { limit: limit });
                    setMyExams(prev => prev.map(e => e.id === examId ? { ...e, limit: limit } : e));
                } catch (err) {
                    console.error("Error updating limit:", err);
                    alert({ ru: 'Ошибка при установке лимита!', uz: 'Cheklovni o\'rnatishda xatolik!', en: 'Error setting limit!' }[lang] || "Cheklovni o'rnatishda xatolik!");
                }
            } else {
                alert({ ru: "Пожалуйста, введите правильное число!", uz: "Iltimos, to'g'ri son kiriting!", en: "Please enter a valid number!" }[lang] || "Iltimos, to'g'ri son kiriting!");
            }
        }
    };

    const downloadTestAsWord = async (exam) => {
        const { Document, Packer, Paragraph, TextRun } = await import('docx');
        const { saveAs } = await import('file-saver');

        const children = [];

        // Title
        children.push(
            new Paragraph({
                children: [new TextRun({ text: exam.title || 'Test', bold: true, size: 32 })],
            })
        );
        children.push(new Paragraph({ children: [new TextRun({ text: '' })] }));

        // Questions and options
        exam.data?.tests?.forEach((t, idx) => {
            children.push(
                new Paragraph({
                    children: `${idx + 1}. ${t.question}`.split('\n').map((line, li) => new TextRun({ text: line, bold: true, break: li > 0 ? 1 : 0 })),
                })
            );
            t.options?.forEach((opt, oIdx) => {
                children.push(
                    new Paragraph({
                        children: [new TextRun({ text: `   ${String.fromCharCode(65 + oIdx)}. ${opt}` })],
                        indent: { left: 360 },
                    })
                );
            });
            children.push(new Paragraph({ children: [new TextRun({ text: '' })] }));
        });

        // Javoblar kaliti
        const tests = exam.data?.tests || [];
        if (tests.length) {
            children.push(new Paragraph({ children: [new TextRun({ text: "Javoblar kaliti", bold: true, size: 28 })] }));
            children.push(new Paragraph({ children: [new TextRun({ text: tests.map((t, i) => `${i + 1}-${String.fromCharCode(65 + (t.answer ?? 0))}`).join(',  ') })] }));
        }

        const doc = new Document({ sections: [{ children }] });
        const blob = await Packer.toBlob(doc);
        saveAs(blob, `${exam.title || 'test'}.docx`);
    };

    const searchLower = search.trim().toLowerCase();
    const visibleExams = myExams.filter(exam => {
        if (filter === 'shared' && !exam.shared) return false;
        if (filter === 'mine' && !isMine(exam)) return false;
        if (searchLower && !`${exam.title || ''} ${exam.teacherName || ''}`.toLowerCase().includes(searchLower)) return false;
        return true;
    });

    return (
        <DashboardLayout role="teacher" user={user} onLogout={onLogout}>
            <div className="max-w-5xl mx-auto animate-[fadeInUp_0.4s_ease-out]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
                    <div className="flex items-center gap-4">
                        <div className="w-14 h-14 bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 rounded-2xl flex items-center justify-center text-2xl shadow-lg">
                            <i className="fa-solid fa-list-check"></i>
                        </div>
                        <div>
                            <h2 className="text-2xl font-black text-white">{ { ru: 'База тестов', uz: 'Testlar bazasi', en: 'Tests Database' }[lang] || 'Testlar bazasi' }</h2>
                            <p className="text-slate-400 text-sm mt-1">
                                { { ru: 'Управляйте тестами и загружайте массово (Word, PDF, PPTX).', uz: 'Testlarni boshqarish va ommaviy yuklash (Word, PDF, PPTX formatida).', en: 'Manage tests and upload in bulk (Word, PDF, PPTX).' }[lang] || 'Testlarni boshqarish va ommaviy yuklash (Word, PDF, PPTX formatida).' }
                            </p>
                        </div>
                    </div>
                    {/* AI generator ga o'tish tugmasi */}
                    <button
                        onClick={() => window.location.href = '/teacher'}
                        className="flex items-center gap-2 px-5 py-3 bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white font-bold rounded-xl text-sm transition-all shadow-lg shadow-blue-900/40 hover:-translate-y-0.5 shrink-0"
                    >
                        <i className="fa-solid fa-wand-magic-sparkles"></i>
                        { { ru: 'AI: Создать тест', uz: 'AI: Test Yaratish', en: 'AI: Create Test' }[lang] || 'AI: Test Yaratish' }
                    </button>
                </div>

            {/* YUKLASH BO'LIMI */}
            <div className="bg-slate-900 rounded-2xl p-6 md:p-8 border border-slate-700 shadow-xl mb-8">
                <h3 className="text-lg font-bold text-white mb-2">{ { ru: 'Массовая загрузка (до 3000 тестов)', uz: 'Ommaviy yuklash (3000 tagacha test)', en: 'Bulk upload (up to 3000 tests)' }[lang] || 'Ommaviy yuklash (3000 tagacha test)' }</h3>
                <p className="text-slate-400 text-sm mb-6">
                    { { ru: 'Выберите Word (.docx), PDF или PPTX файл с вопросами. Система автоматически разобьет их на части (по 500 тестов) для безопасности загрузки.', uz: 'Testlar bilan to\'la Word (.docx), PDF yoki PPTX faylini tanlang. Tizim avtomatik ravishda testlarni o\'qib, 500 tadan bo\'lib bazaga yuklaydi.', en: 'Select a Word (.docx), PDF or PPTX file full of questions. The system will automatically split them into parts (500 tests each) for safe upload.' }[lang] || 'Testlar bilan to\'la Word (.docx), PDF yoki PPTX faylini tanlang. Tizim avtomatik ravishda testlarni o\'qib, 500 tadan bo\'lib bazaga yuklaydi.' }
                </p>

                    <label className={`w-full py-10 flex flex-col items-center justify-center gap-3 font-bold text-sm rounded-2xl transition-all cursor-pointer border-2 border-dashed ${isUploading ? 'border-slate-600 bg-slate-800/50 cursor-not-allowed' : 'border-emerald-500/50 hover:border-emerald-400 hover:bg-emerald-500/5'}`}>
                        {isUploading ? (
                            <>
                                <i className="fa-solid fa-circle-notch fa-spin text-4xl text-emerald-500 mb-2"></i>
                                <span className="text-emerald-400">{ { ru: 'Загрузка...', uz: 'Yuklanmoqda...', en: 'Uploading...' }[lang] || 'Yuklanmoqda...' } {progress.current} / {progress.total}</span>
                            </>
                        ) : (
                            <>
                                <i className="fa-solid fa-cloud-arrow-up text-4xl text-emerald-500 mb-2"></i>
                                <span className="text-emerald-400 text-lg">{ { ru: 'Выберите файл Word, PDF или PPTX', uz: 'Word, PDF yoki PPTX faylini tanlang', en: 'Select Word, PDF or PPTX file' }[lang] || 'Word, PDF yoki PPTX faylini tanlang' }</span>
                                <span className="text-slate-500 text-xs mt-1">{ { ru: 'готовые тесты в формате .docx, .pdf или .pptx', uz: '.docx, .pdf yoki .pptx formatidagi tayyor testlar', en: 'ready-made tests in .docx, .pdf or .pptx format' }[lang] || '.docx, .pdf yoki .pptx formatidagi tayyor testlar' }</span>
                            </>
                        )}
                        <input 
                            type="file" 
                            accept=".docx,.pdf,.pptx" 
                            className="hidden" 
                            disabled={isUploading} 
                            onChange={handleBulkTestUpload} 
                        />
                    </label>

                    {uploadResults.length > 0 && (
                        <div className="mt-8 space-y-3">
                            <h4 className="text-sm font-bold text-slate-300 uppercase tracking-widest mb-3">{ { ru: 'Результаты загрузки:', uz: 'Yuklash natijalari:', en: 'Upload results:' }[lang] || 'Yuklash natijalari:' }</h4>
                            {uploadResults.map((res, idx) => (
                                <div key={idx} className={`p-4 rounded-xl border flex justify-between items-center ${res.success ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-rose-500/10 border-rose-500/30'}`}>
                                    <div>
                                        <p className={`font-bold text-sm ${res.success ? 'text-emerald-400' : 'text-rose-400'}`}>
                                            {res.success ? <><i className="fa-solid fa-check-circle mr-2"></i> {res.title}</> : <><i className="fa-solid fa-triangle-exclamation mr-2"></i> { { ru: 'Ошибка', uz: 'Xatolik', en: 'Error' }[lang] || 'Xatolik' }</>}
                                        </p>
                                        {res.success ? (
                                            <div className="text-xs text-slate-400 mt-1 space-y-0.5">
                                                <p>{res.testsCount} { { ru: 'тестов размещено (закрыт — откройте для студентов)', uz: "ta test joylandi (Yopiq holatda — talabalar uchun \"Ochiq\" qiling)", en: 'tests placed (hidden — open it for students)' }[lang] || 'ta test joylandi' }</p>
                                                {res.skipped > 0 && <p className="text-amber-400">{res.skipped} { { ru: 'блоков не распознано и пропущено', uz: "ta blok tushunilmadi va o'tkazib yuborildi", en: 'blocks could not be read and were skipped' }[lang] }</p>}
                                                {res.assumedA > 0 && <p className="text-amber-400">{res.assumedA} { { ru: 'вопросов без отметки — правильным считается вариант A', uz: "ta savolda javob belgisi yo'q — A varianti to'g'ri deb olindi", en: 'questions had no answer mark — option A taken as correct' }[lang] }</p>}
                                            </div>
                                        ) : (
                                            <p className="text-xs text-rose-300 mt-1">{res.error}</p>
                                        )}
                                    </div>
                                    {res.success && (
                                        <button onClick={() => {navigator.clipboard.writeText(res.link); alert({ ru: 'Ссылка скопирована!', uz: 'Havola nusxalandi!', en: 'Link copied!' }[lang] || "Havola nusxalandi!")}} className="text-emerald-400 hover:text-white hover:bg-emerald-500/20 px-3 py-1.5 rounded-lg text-xs font-bold border border-emerald-500/30 transition-all">
                                            { { ru: 'Копировать', uz: 'Nusxa olish', en: 'Copy' }[lang] || 'Nusxa olish' }
                                        </button>
                                    )}
                                </div>
                            ))}
                            
                            {debugText && uploadResults.some(r => !r.success) && (
                                <button 
                                    onClick={handleDownloadDebug}
                                    className="w-full mt-4 bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 border border-amber-500/30 rounded-xl py-3 px-4 font-semibold transition-all flex items-center justify-center gap-2"
                                >
                                    <i className="fa-solid fa-bug"></i>
                                    { { ru: 'Скачать LOG файл для анализа ошибок (Debug)', uz: 'Xatoliklarni tahlil qilish uchun LOG faylni yuklab olish (Debug)', en: 'Download LOG file for error analysis (Debug)' }[lang] || 'Xatoliklarni tahlil qilish uchun LOG faylni yuklab olish (Debug)' }
                                </button>
                            )}
                        </div>
                    )}
                </div>

                {/* BARCHA TESTLAR (hamma o'qituvchilarga umumiy) */}
                <div className="bg-slate-900 rounded-2xl p-6 md:p-8 border border-slate-700 shadow-xl mb-8">
                    <div className="mb-5 border-b border-slate-800 pb-4">
                        <h3 className="text-lg font-bold text-white">
                            <i className="fa-solid fa-folder-open text-blue-500 mr-2"></i>
                            { { ru: 'Все тесты (общие для преподавателей)', uz: "Barcha testlar (hamma o'qituvchilarga umumiy)", en: 'All tests (shared by teachers)' }[lang] || "Barcha testlar" }
                        </h3>
                        <p className="text-xs text-slate-500 mt-1">
                            { { ru: 'Здесь видны общая база и тесты всех преподавателей. Удалять и переименовывать может только автор.', uz: "Bu yerda umumiy baza va barcha o'qituvchilar yuklagan testlar ko'rinadi. O'chirish va nomini o'zgartirish faqat muallifga ruxsat.", en: 'Shows the shared base and tests uploaded by every teacher. Only the author can delete or rename.' }[lang] }
                        </p>
                    </div>

                    {baseImport && !baseImport.error && (
                        <div className="mb-4 p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-sm">
                            <i className="fa-solid fa-circle-notch fa-spin mr-2"></i>
                            { { ru: 'Общая база загружается на платформу', uz: 'Umumiy baza platformaga joylanmoqda', en: 'Uploading the shared base' }[lang] }: {baseImport.current}/{baseImport.total}
                        </div>
                    )}
                    {baseImport?.error && (
                        <div className="mb-4 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
                            <i className="fa-solid fa-triangle-exclamation mr-2"></i>
                            { { ru: 'Не удалось загрузить общую базу: ', uz: 'Umumiy bazani joylab bo\'lmadi: ', en: 'Could not upload the shared base: ' }[lang] }{baseImport.error}
                            <button onClick={() => fetchMyExams(true)} className="ml-3 underline font-bold">{ { ru: 'Повторить', uz: 'Qayta urinish', en: 'Retry' }[lang] }</button>
                        </div>
                    )}
                    {loadError && (
                        <div className="mb-4 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
                            <i className="fa-solid fa-triangle-exclamation mr-2"></i>
                            { { ru: 'Не удалось загрузить тесты: ', uz: "Testlarni yuklab bo'lmadi: ", en: 'Could not load tests: ' }[lang] }{loadError}
                        </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-3 mb-5">
                        <div className="flex gap-1 p-1 bg-slate-800 rounded-xl border border-slate-700">
                            {[
                                ['all', { ru: 'Все', uz: 'Hammasi', en: 'All' }],
                                ['shared', { ru: 'Общая база', uz: 'Umumiy baza', en: 'Shared base' }],
                                ['mine', { ru: 'Мои', uz: 'Meniki', en: 'Mine' }],
                            ].map(([key, label]) => (
                                <button key={key} onClick={() => setFilter(key)} className={`px-3 py-2 rounded-lg text-xs font-bold transition-all ${filter === key ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'}`}>
                                    {label[lang] || label.uz}
                                </button>
                            ))}
                        </div>
                        <input
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder={ { ru: 'Поиск по названию или автору...', uz: "Nomi yoki muallif bo'yicha qidirish...", en: 'Search by title or author...' }[lang] }
                            className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-4 py-2 text-white text-sm placeholder-slate-600 focus:outline-none focus:border-blue-500"
                        />
                    </div>
                    
                    {isLoadingExams ? (
                        <div className="flex flex-col items-center py-10">
                            <i className="fa-solid fa-circle-notch fa-spin text-3xl text-slate-500 mb-3"></i>
                            <p className="text-slate-400 text-sm">{ { ru: 'Загрузка тестов...', uz: 'Testlar yuklanmoqda...', en: 'Loading tests...' }[lang] || 'Testlar yuklanmoqda...' }</p>
                        </div>
                    ) : visibleExams.length === 0 ? (
                        <div className="text-center py-10 bg-slate-800/50 rounded-xl border border-slate-700/50">
                            <i className="fa-regular fa-folder-open text-4xl text-slate-600 mb-3 block"></i>
                            <p className="text-slate-400 text-sm">{ { ru: 'Тесты еще не загружены.', uz: 'Hali hech qanday test yuklanmagan.', en: 'No tests uploaded yet.' }[lang] || 'Hali hech qanday test yuklanmagan.' }</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 gap-4">
                            {visibleExams.map((exam) => (
                                <div key={exam.id} className="bg-slate-800 border border-slate-700 hover:border-slate-500 transition-all p-4 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-4 group">
                                    <div className="flex-1">
                                        <div className="flex items-center gap-2 mb-1">
                                            <h4 className="font-bold text-white text-base">{exam.title}</h4>
                                            {isMine(exam) && !exam.shared && (
                                            <button onClick={() => handleEditTitle(exam.id, exam.title)} className="text-slate-500 hover:text-blue-400 text-xs px-2" title={ { ru: 'Изменить имя', uz: 'Nomini o\'zgartirish', en: 'Change name' }[lang] || 'Nomini o\'zgartirish' }>
                                                <i className="fa-solid fa-pen"></i>
                                            </button>
                                            )}
                                            <button
                                              onClick={() => downloadTestAsWord(exam)}
                                              className="px-3 py-1.5 bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500 hover:text-white rounded-lg text-xs font-bold border border-indigo-500/30 transition-all"
                                              title={ { ru: 'Скачать тест в Word', uz: 'Testni Word formatida yuklab olish', en: 'Download test as Word' }[lang] || 'Download test as Word' }
                                            >
                                              <i className="fa-solid fa-file-word mr-1"></i> { { ru: 'Word', uz: 'Word', en: 'Word' }[lang] || 'Word' }
                                            </button>
                                        </div>
                                        <div className="flex items-center gap-4 text-xs text-slate-400">
                                            <span><i className="fa-solid fa-calendar-alt mr-1"></i> {exam.createdAt ? new Date(exam.createdAt.toMillis()).toLocaleDateString() : ({ ru: 'Новый', uz: 'Yangi', en: 'New' }[lang] || 'Yangi')}</span>
                                            <span><i className="fa-solid fa-list-check mr-1"></i> {exam.data?.tests?.length || 0} { { ru: 'вопросов', uz: 'ta savol', en: 'questions' }[lang] || 'ta savol' }</span>
                                            <span className={exam.shared ? 'text-indigo-400 font-bold' : (isMine(exam) ? 'text-emerald-400' : '')}>
                                                <i className={`fa-solid ${exam.shared ? 'fa-database' : 'fa-user'} mr-1`}></i>
                                                {exam.shared ? ({ ru: 'Общая база', uz: 'Umumiy baza', en: 'Shared base' }[lang]) : isMine(exam) ? ({ ru: 'Вы', uz: 'Siz', en: 'You' }[lang]) : (exam.teacherName || "O'qituvchi")}
                                            </span>
                                        </div>
                                    </div>
                                    
                                    <div className="flex flex-wrap items-center gap-2 mt-2 md:mt-0">
                                        <button 
                                            onClick={() => handleToggleStatus(exam.id, exam.status || 'hidden', exam.title)}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                                                exam.status === 'published' 
                                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500 hover:text-white' 
                                                : 'bg-amber-500/10 text-amber-400 border-amber-500/30 hover:bg-amber-500 hover:text-white'
                                            }`}
                                            title={ { ru: 'Включить/выключить видимость', uz: 'Talabalarga ko\'rinishini yoqish/o\'chirish (Dopusk)', en: 'Toggle visibility for students' }[lang] || 'Talabalarga ko\'rinishini yoqish/o\'chirish (Dopusk)' }
                                        >
                                            <i className={`fa-solid ${exam.status === 'published' ? 'fa-eye' : 'fa-eye-slash'} mr-1`}></i> 
                                            {exam.status === 'published' ? ({ ru: 'Открыт', uz: 'Ochiq', en: 'Open' }[lang] || 'Ochiq') : ({ ru: 'Закрыт', uz: 'Yopiq', en: 'Closed' }[lang] || 'Yopiq')}
                                        </button>
                                        <button 
                                            onClick={() => handleSetLimit(exam.id, exam.limit, exam.data?.tests?.length || 0)}
                                            className="px-3 py-1.5 bg-purple-500/10 text-purple-400 hover:bg-purple-500 hover:text-white rounded-lg text-xs font-bold border border-purple-500/30 transition-all"
                                            title={ { ru: 'Установить количество вопросов', uz: 'Talabaga tushadigan savollar sonini belgilash', en: 'Set number of questions for students' }[lang] || 'Talabaga tushadigan savollar sonini belgilash' }
                                        >
                                            <i className="fa-solid fa-filter mr-1"></i> {exam.limit ? `Limit: ${exam.limit}` : ({ ru: 'Лимит', uz: 'Cheklov', en: 'Limit' }[lang] || 'Cheklov')}
                                        </button>
                                        <button 
                                            onClick={() => setSelectedExam(exam)}
                                            className="px-3 py-1.5 bg-blue-500/10 text-blue-400 hover:bg-blue-500 hover:text-white rounded-lg text-xs font-bold border border-blue-500/30 transition-all"
                                        >
                                            <i className="fa-solid fa-eye mr-1"></i> { { ru: 'Посмотреть', uz: 'Ko\'rish', en: 'View' }[lang] || 'Ko\'rish' }
                                        </button>
                                        <button 
                                            onClick={() => handleViewResults(exam)}
                                            className="px-3 py-1.5 bg-violet-500/10 text-violet-400 hover:bg-violet-500 hover:text-white rounded-lg text-xs font-bold border border-violet-500/30 transition-all"
                                            title={ { ru: 'Посмотреть результаты студентов', uz: 'Talabalar natijalarini ko\'rish', en: 'View student results' }[lang] || 'Talabalar natijalarini ko\'rish' }
                                        >
                                            <i className="fa-solid fa-chart-simple mr-1"></i> { { ru: 'Результаты', uz: 'Natijalar', en: 'Results' }[lang] || 'Natijalar' }
                                        </button>
                                        <button 
                                            onClick={() => {navigator.clipboard.writeText(`${window.location.origin}/test?id=${exam.id}`); alert({ ru: 'Ссылка скопирована!', uz: 'Havola nusxalandi!', en: 'Link copied!' }[lang] || "Havola nusxalandi!")}} 
                                            className="px-3 py-1.5 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500 hover:text-white rounded-lg text-xs font-bold border border-emerald-500/30 transition-all"
                                        >
                                            <i className="fa-solid fa-link mr-1"></i> { { ru: 'Получить ссылку', uz: 'Link olish', en: 'Get link' }[lang] || 'Link olish' }
                                        </button>
                                        {isMine(exam) && !exam.shared && (
                                        <button 
                                            onClick={() => handleDeleteExam(exam.id, exam.title)}
                                            className="px-3 py-1.5 bg-rose-500/10 text-rose-400 hover:bg-rose-500 hover:text-white rounded-lg text-xs font-bold border border-rose-500/30 transition-all"
                                        >
                                            <i className="fa-solid fa-trash"></i>
                                        </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* Test Preview Modal */}
            {selectedExam && createPortal(
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-[fadeIn_0.2s_ease-out]">
                    <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
                        <div className="p-5 border-b border-slate-800 flex justify-between items-center bg-slate-800/50">
                            <h3 className="font-bold text-white text-lg truncate pr-4">{selectedExam.title}</h3>
                            <button onClick={() => setSelectedExam(null)} className="w-8 h-8 rounded-full bg-slate-700 text-slate-300 hover:bg-rose-500 hover:text-white flex items-center justify-center transition-colors">
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                        <div className="p-6 overflow-y-auto custom-scrollbar flex-1 bg-slate-900">
                            {(!selectedExam.data?.tests || selectedExam.data.tests.length === 0) ? (
                                <p className="text-slate-400 text-center py-10">{ { ru: 'Вопросы не найдены в этой базе.', uz: 'Bu bazada savollar topilmadi.', en: 'No questions found in this base.' }[lang] || 'Bu bazada savollar topilmadi.' }</p>
                            ) : (
                                <div className="space-y-6">
                                    {selectedExam.data.tests.map((test, i) => (
                                        <div key={i} className="bg-slate-800 p-5 rounded-xl border border-slate-700">
                                            <p className="text-white font-bold mb-3 whitespace-pre-line">{i + 1}. {test.question}</p>
                                            <div className="space-y-2">
                                                {test.options.map((opt, j) => (
                                                    <div key={j} className={`p-2 rounded-lg text-sm border ${j === test.answer ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300 font-bold' : 'bg-slate-900 border-slate-700 text-slate-400'}`}>
                                                        {String.fromCharCode(65 + j)}) {opt}
                                                        {j === test.answer && <i className="fa-solid fa-check float-right mt-0.5"></i>}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Exam Results Modal */}
            {showResultsExam && createPortal(
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-[fadeIn_0.2s_ease-out]">
                    <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
                        <div className="p-5 border-b border-slate-800 flex justify-between items-center bg-slate-800/50">
                            <div>
                                <h3 className="font-bold text-white text-lg pr-4">{ { ru: 'Результаты Теста', uz: 'Test Natijalari', en: 'Test Results' }[lang] || 'Test Natijalari' }</h3>
                                <p className="text-xs text-slate-400 mt-1">{showResultsExam.title}</p>
                            </div>
                            <button onClick={() => setShowResultsExam(null)} className="w-8 h-8 rounded-full bg-slate-700 text-slate-300 hover:bg-rose-500 hover:text-white flex items-center justify-center transition-colors">
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        </div>
                        <div className="p-6 overflow-y-auto custom-scrollbar flex-1 bg-slate-900">
                            {isLoadingResults ? (
                                <div className="flex justify-center items-center py-10">
                                    <i className="fa-solid fa-circle-notch fa-spin text-3xl text-slate-500"></i>
                                </div>
                            ) : examResultsData.length === 0 ? (
                                <p className="text-slate-400 text-center py-10">
                                    <i className="fa-solid fa-ghost text-4xl mb-4 block opacity-50"></i>
                                    { { ru: 'Пока ни один студент не решил этот тест.', uz: 'Hozircha hech qanday talaba bu testni yechmagan.', en: 'No student has solved this test yet.' }[lang] || 'Hozircha hech qanday talaba bu testni yechmagan.' }
                                </p>
                            ) : (
                                <div className="space-y-3">
                                    {examResultsData.map((res, i) => (
                                        <div key={i} className="flex justify-between items-center p-4 bg-slate-800 rounded-xl border border-slate-700 hover:border-slate-600 transition-colors">
                                            <div className="flex items-center gap-4">
                                                <div className="w-10 h-10 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center font-bold text-lg border border-blue-500/40">
                                                    {i + 1}
                                                </div>
                                                <div>
                                                    <div className="font-bold text-white text-base">{res.displayName || 'Noma\'lum Talaba'}</div>
                                                    <div className="text-xs text-slate-400">{res.email || ''} • {res.updatedAt ? new Date(res.updatedAt.toDate()).toLocaleString('en-GB') : ''}</div>
                                                </div>
                                            </div>
                                            <div className="text-right">
                                                <div className="text-2xl font-black text-emerald-400">{res.score || 0} <span className="text-sm text-slate-500">/ {res.total || 0}</span></div>
                                                <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">{res.percent || 0}% { { ru: 'Усвоение', uz: 'O\'zlashtirish', en: 'Mastery' }[lang] || 'O\'zlashtirish' }</div>
                                            </div>
                                        </div>
                                    ))}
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

export default TeacherTests;
