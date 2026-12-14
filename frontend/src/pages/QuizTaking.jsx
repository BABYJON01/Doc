import React, { useState, useEffect } from 'react';
import { db } from '../firebase';
import { collection, query, orderBy, limit, onSnapshot, setDoc, doc, getDoc, serverTimestamp, addDoc, increment } from 'firebase/firestore';
import { useSearchParams } from 'react-router-dom';
import { methodologicalQuiz, caseStudies, xrayCases } from '../data/quizQuestions';
import { useApp } from '../context/AppContext';

const QuizTaking = ({ onFinish, user }) => {
    const { lang } = useApp();
    const [currentQuestion, setCurrentQuestion] = useState(0);
    const [selectedOption, setSelectedOption] = useState(null);
    const [isAnswered, setIsAnswered] = useState(false);
    const [score, setScore] = useState(0);
    const [showResults, setShowResults] = useState(false);
    const [leaderboard, setLeaderboard] = useState([]);
    const [quizData, setQuizData] = useState(null);
    const [isBlocked, setIsBlocked] = useState(false);
    const [searchParams] = useSearchParams();
    const examId = searchParams.get('id');

    const userName = user?.displayName || user?.email?.split('@')[0] || "Siz";

    useEffect(() => {
        // Fetch Exam Data and User Block Status
        const fetchExamData = async () => {
            if (user?.uid) {
                try {
                    const userSnap = await getDoc(doc(db, "latest_users", user.uid));
                    if (userSnap.exists() && userSnap.data().isBlocked === true) {
                        setIsBlocked(true);
                        setQuizData([]); // Prevent loading
                        return;
                    }
                } catch (err) {
                    console.error("Error checking block status", err);
                }
            }

            if (examId) {
                try {
                    const docSnap = await getDoc(doc(db, "exams", examId));
                    if (docSnap.exists()) {
                        const payload = docSnap.data().data;
                        const status = docSnap.data().status;
                        
                        if (status === 'hidden') {
                            setQuizData([]);
                            return;
                        }

                        let combined = [];
                        if (payload.tests) combined = [...combined, ...payload.tests];
                        if (payload.quizzes) combined = [...combined, ...payload.quizzes];
                        if (payload.xrays) combined = [...combined, ...payload.xrays];
                        if (payload.cases) combined = [...combined, ...payload.cases.map(c => ({...c, isCase: true}))];
                        
                        // Apply limit if teacher has set one
                        const limit = docSnap.data().limit;
                        if (limit && limit > 0 && limit < combined.length) {
                            // Shuffle and slice
                            combined = combined.sort(() => 0.5 - Math.random()).slice(0, limit);
                        }
                        
                        setQuizData(combined.length > 0 ? combined : []);
                    } else {
                        setQuizData([]);
                    }
                } catch (e) {
                    console.error("Failed to fetch exam", e);
                    setQuizData([]);
                }
            } else {
                const stored = JSON.parse(localStorage.getItem('generated_quiz'));
                if (stored && stored.length > 0) {
                     setQuizData(stored);
                } else {
                     // Convert local constants to match the expected schema
                     const localTests = methodologicalQuiz.map(q => ({
                         ...q,
                         answer: q.options.indexOf(q.correctAnswer),
                         topic: q.type || "Ma'lumotlar bazasidan"
                     }));
                     const localXrays = xrayCases.map(x => ({
                         ...x,
                         answer: x.options.indexOf(x.correctAnswer),
                         topic: "Rentgenogrammalar"
                     }));
                     const localCases = caseStudies.map(c => ({
                         ...c,
                         isCase: true,
                         topic: "Vaziyatli Masalalar"
                     }));
                     
                     setQuizData([...localTests, ...localXrays, ...localCases]);
                }
            }
        };
        fetchExamData();

        // Real-time listener for the leaderboard from Firestore, isolated by exam
        const leaderboardRef = examId ? collection(db, "exams", examId, "leaderboard") : collection(db, "leaderboard");
        const q = query(leaderboardRef, orderBy("score", "desc"), limit(10));
        
        const unsubscribe = onSnapshot(q, (querySnapshot) => {
            const players = [];
            querySnapshot.forEach((doc) => {
                players.push({ id: doc.id, ...doc.data() });
            });
            setLeaderboard(players);
        });

        return () => unsubscribe();
    }, [examId, user]);

    if (!quizData && !isBlocked) {
        return <div className="min-h-screen bg-slate-900 flex items-center justify-center"><i className="fa-solid fa-circle-notch fa-spin text-4xl text-blue-500"></i></div>;
    }

    if (isBlocked) {
        return (
            <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-4">
                <div className="max-w-md w-full bg-slate-800 rounded-2xl border border-rose-500/30 p-8 text-center shadow-2xl animate-[fadeInUp_0.4s_ease-out]">
                    <div className="w-20 h-20 bg-rose-500/10 border-2 border-rose-500/50 text-rose-500 rounded-full flex items-center justify-center text-4xl shadow-lg shadow-rose-500/20 mx-auto mb-6">
                        <i className="fa-solid fa-lock"></i>
                    </div>
                    <h2 className="text-2xl font-black text-white mb-2">{ { ru: 'Доступ ограничен', uz: 'Kirish cheklangan', en: 'Access Restricted' }[lang] || 'Kirish cheklangan' }</h2>
                    <p className="text-slate-400 text-sm mb-8 leading-relaxed">
                        { { ru: 'Уважаемый студент, ваш доступ к тестам временно ограничен преподавателем. Пожалуйста, обратитесь к преподавателю, чтобы узнать причину.', uz: 'Hurmatli talaba, sizning test ishlash huquqingiz o\'qituvchi tomonidan vaqtincha cheklangan. Iltimos, sababini bilish uchun o\'qituvchingizga murojaat qiling.', en: 'Dear student, your test access has been temporarily restricted by the teacher. Please contact your teacher to find out the reason.' }[lang] || 'Hurmatli talaba, sizning test ishlash huquqingiz o\'qituvchi tomonidan vaqtincha cheklangan. Iltimos, sababini bilish uchun o\'qituvchingizga murojaat qiling.' }
                    </p>
                    <button onClick={onFinish} className="w-full py-3.5 bg-slate-700 hover:bg-slate-600 text-white font-bold rounded-xl transition-colors shadow-lg">
                        <i className="fa-solid fa-house mr-2"></i> { { ru: 'Вернуться на главную', uz: 'Bosh sahifaga qaytish', en: 'Back to home' }[lang] || 'Bosh sahifaga qaytish' }
                    </button>
                </div>
            </div>
        );
    }

    if (quizData.length === 0) {
        return <div className="min-h-screen bg-slate-900 flex items-center justify-center text-white"><p>{ { ru: 'Этот экзамен не найден (или нет тестов).', uz: 'Ushbu imtihon majmuasi topilmadi (Yoki testlar yo\'q).', en: 'This exam was not found (Or there are no tests).' }[lang] || 'Ushbu imtihon majmuasi topilmadi (Yoki testlar yo\'q).' }</p></div>;
    }

    const currentQ = quizData[currentQuestion];

    const updateScoreInFirebase = async (newScore) => {
        if (!user?.uid) return;
        try {
            const leaderboardRef = examId ? collection(db, "exams", examId, "leaderboard") : collection(db, "leaderboard");
            await setDoc(doc(leaderboardRef, user.uid), {
                name: userName,
                score: newScore * 100,
                status: "yechmoqda...",
                updatedAt: serverTimestamp()
            }, { merge: true });
        } catch (e) {
            console.error("Firebase Update Error:", e);
        }
    };

    const handleOptionSelect = (index) => {
        if (isAnswered) return;
        setSelectedOption(index);
        setIsAnswered(true);

        const isCorrect = index === currentQ.answer;
        if (isCorrect) {
            const newScore = score + 1;
            setScore(newScore);
            updateScoreInFirebase(newScore);
        }
    };

    const handleNext = () => {
        if (currentQuestion + 1 < quizData.length) {
            setCurrentQuestion(currentQuestion + 1);
            setSelectedOption(null);
            setIsAnswered(false);
        } else {
            setShowResults(true);

            // Record to Firestore instead of localStorage
            if (user?.uid) {
                const totalQ = quizData.length;
                const percent = Math.round((score / totalQ) * 100);
                const xpEarned = score * 10;
                
                // Add to student_results collection
                const resultData = {
                    userId: user.uid,
                    topic: currentQ.topic || "Mavzulashtirilgan Diagnostika",
                    score: score,
                    total: totalQ,
                    percent: percent,
                    xpEarned: xpEarned,
                    createdAt: serverTimestamp(),
                    dateText: new Date().toLocaleDateString("en-GB")
                };
                if (examId) {
                    resultData.examId = examId;
                }

                addDoc(collection(db, 'student_results'), resultData).catch(err => console.error("Error saving result:", err));

                // Update total stats in user_stats
                setDoc(doc(db, 'user_stats', user.uid), {
                    userId: user.uid,
                    totalXP: increment(xpEarned),
                    totalTests: increment(1),
                    totalScoreSum: increment(percent),
                    lastActive: serverTimestamp()
                }, { merge: true }).catch(err => console.error("Error updating stats:", err));

                // Submit final score status for exam leaderboard
                if (examId) {
                    const leaderboardRef = collection(db, "exams", examId, "leaderboard");
                    setDoc(doc(leaderboardRef, user.uid), {
                        userId: user.uid,
                        displayName: user.displayName || "Talaba",
                        email: user.email || "",
                        score: score,
                        total: totalQ,
                        percent: percent,
                        status: "tugatdi",
                        updatedAt: serverTimestamp()
                    }, { merge: true });
                }
            }
        }
    };


    if (showResults) {
        const percent = Math.round((score / quizData.length) * 100);
        return (
            <div className="min-h-screen bg-slate-900 text-slate-100 font-sans p-4 flex flex-col items-center justify-center">
                <div className="max-w-xl w-full bg-slate-800 rounded-2xl p-6 sm:p-8 border-t-4 border-emerald-500 shadow-2xl text-center">
                    <div className="w-16 h-16 rounded-full bg-emerald-500/10 border-2 border-emerald-500 flex items-center justify-center mx-auto mb-4">
                        <i className="fa-solid fa-graduation-cap text-2xl text-emerald-400"></i>
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-bold mb-1">{ { ru: 'Тест завершен!', uz: 'Test Yakunlandi!', en: 'Test Completed!' }[lang] || 'Test Yakunlandi!' }</h1>
                    <p className="text-slate-400 text-sm mb-6">{ { ru: 'Ваш результат рассчитан', uz: 'Natijangiz hisoblandi', en: 'Your score has been calculated' }[lang] || 'Natijangiz hisoblandi' }</p>
                    
                    <div className="flex justify-center items-center gap-6 mb-6">
                        <div className="text-center">
                            <div className="text-4xl sm:text-5xl font-black text-emerald-400 mb-1">{score}/{quizData.length}</div>
                            <div className="text-xs text-slate-400 uppercase tracking-widest font-bold">{ { ru: 'Ваш результат', uz: 'Natijangiz', en: 'Your Score' }[lang] || 'Natijangiz' }</div>
                        </div>
                        <div className="w-px h-12 bg-slate-700"></div>
                        <div className="text-center">
                            <div className="text-3xl font-bold text-blue-400 mb-1">{percent}%</div>
                            <div className="text-xs text-slate-400 uppercase tracking-widest font-bold">{ { ru: 'Усвоение', uz: 'O\'zlashtirish', en: 'Mastery' }[lang] || 'O\'zlashtirish' }</div>
                        </div>
                    </div>

                    {/* Progress bar */}
                    <div className="w-full bg-slate-700 rounded-full h-2 mb-6">
                        <div
                            className={`h-2 rounded-full transition-all duration-700 ${percent >= 70 ? 'bg-emerald-500' : percent >= 50 ? 'bg-yellow-500' : 'bg-rose-500'}`}
                            style={{ width: `${percent}%` }}
                        />
                    </div>

                    {score < quizData.length && (
                        <div className="bg-slate-900 rounded-xl p-4 border border-rose-500/30 text-left mb-6">
                            <h3 className="text-sm font-bold text-white mb-2 flex items-center gap-2">
                                <i className="fa-solid fa-notes-medical text-rose-500"></i> { { ru: 'Рекомендация ИИ', uz: 'AI Tavsiyasi', en: 'AI Recommendation' }[lang] || 'AI Tavsiyasi' }
                            </h3>
                            <p className="text-slate-400 text-xs leading-relaxed">
                                { { ru: 'Вы выбрали неправильный ответ в некоторых вопросах. Рекомендуем пересмотреть тему.', uz: 'Groq AI tahlili: Ba\'zi savollarda noto\'g\'ri javob tanladingiz. Mavzuni qayta ko\'rib chiqishni maslahat beramiz.', en: 'Groq AI analysis: You selected the wrong answer in some questions. We recommend reviewing the topic.' }[lang] || 'Groq AI tahlili: Ba\'zi savollarda noto\'g\'ri javob tanladingiz. Mavzuni qayta ko\'rib chiqishni maslahat beramiz.' }
                            </p>
                        </div>
                    )}

                    <button onClick={onFinish} className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl transition-colors">
                        <i className="fa-solid fa-house mr-2"></i> { { ru: 'Вернуться на главную', uz: 'Bosh sahifaga qaytish', en: 'Back to home' }[lang] || 'Bosh sahifaga qaytish' }
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-slate-900 text-slate-100 font-sans flex flex-col lg:flex-row text-sm">
            
            {/* Main Quiz Area */}
            <div className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto">
                {/* Header */}
                <header className="flex justify-between items-center mb-6 pb-4 border-b border-slate-800">
                    <div className="flex-1 min-w-0 mr-3">
                        <h2 className="text-sm sm:text-base font-bold text-slate-300 truncate">
                            {currentQ.topic ? `Mavzu: ${currentQ.topic}` : 'AI Test'}
                        </h2>
                    </div>
                    <div className="text-right shrink-0">
                        <div className="text-xl sm:text-2xl font-black text-white">
                            {currentQuestion + 1} <span className="text-slate-500 text-base">/ {quizData.length}</span>
                        </div>
                        <div className="text-[10px] text-emerald-400 font-bold">{score} { { ru: 'прав.', uz: 'to\'g\'ri', en: 'correct' }[lang] || 'to\'g\'ri' }</div>
                    </div>
                </header>

                {/* Progress bar */}
                <div className="w-full bg-slate-800 rounded-full h-1.5 mb-6">
                    <div
                        className="bg-blue-500 h-1.5 rounded-full transition-all duration-500"
                        style={{ width: `${((currentQuestion) / quizData.length) * 100}%` }}
                    />
                </div>

                <div className="max-w-2xl mx-auto space-y-4">
                    <h3 className="text-lg sm:text-xl font-bold text-white leading-relaxed whitespace-pre-line">{currentQ.question}</h3>
                    
                    {currentQ.image && (
                        <div className="w-full bg-slate-100 rounded-xl overflow-hidden flex justify-center">
                            <img src={currentQ.image} alt="Medical" className="max-h-48 sm:max-h-64 object-contain opacity-90 mix-blend-multiply" />
                        </div>
                    )}

                    {currentQ.isCase ? (
                        <div className="space-y-4">
                            <div className="bg-rose-500/10 p-4 sm:p-6 rounded-xl border border-rose-500/20">
                                <p className="text-rose-400 font-bold mb-2 flex items-center gap-2">
                                    <i className="fa-solid fa-stethoscope"></i> { { ru: 'Ситуационная Задача', uz: 'Vaziyatli Masala', en: 'Case Study' }[lang] || 'Vaziyatli Masala' }: {currentQ.title}
                                </p>
                                <p className="text-slate-300 italic mb-4 leading-relaxed">"{currentQ.scenario}"</p>
                                <p className="text-white font-bold">{currentQ.question}</p>
                            </div>
                            
                            {!isAnswered ? (
                                <div className="space-y-3">
                                    <textarea 
                                        className="w-full bg-slate-800 border-2 border-slate-700 rounded-xl p-4 text-white focus:border-blue-500 outline-none transition-colors" 
                                        rows="4" 
                                        placeholder={ { ru: 'Напишите свой план диагностики и лечения подробно...', uz: 'Diagnostika va davolash rejangizni batafsil yozing...', en: 'Write your diagnosis and treatment plan in detail...' }[lang] || 'Diagnostika va davolash rejangizni batafsil yozing...' }
                                        onChange={(e) => setSelectedOption(e.target.value)}
                                        value={typeof selectedOption === 'string' ? selectedOption : ''}
                                    ></textarea>
                                    <button 
                                        disabled={!selectedOption || String(selectedOption).trim().length === 0}
                                        onClick={() => setIsAnswered(true)} 
                                        className={`w-full py-3.5 font-black rounded-xl transition-all shadow-lg ${(!selectedOption || String(selectedOption).trim().length === 0) ? 'bg-slate-700 text-slate-500 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-500 text-white shadow-blue-500/30 hover:-translate-y-1'}`}
                                    >
                                        { { ru: 'Проверить ответ', uz: 'Javobni Tekshirish', en: 'Check Answer' }[lang] || 'Javobni Tekshirish' } <i className="fa-solid fa-check-double ml-1"></i>
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-4 animate-[fadeIn_0.5s_ease-out]">
                                    <div className="bg-slate-800 p-4 sm:p-5 rounded-xl border border-slate-700">
                                        <p className="text-slate-400 text-xs font-bold uppercase tracking-widest mb-2">{ { ru: 'Ваш ответ', uz: 'Sizning javobingiz', en: 'Your answer' }[lang] || 'Sizning javobingiz' }</p>
                                        <p className="text-white leading-relaxed">{selectedOption}</p>
                                    </div>
                                    <div className="bg-emerald-500/10 p-4 sm:p-5 rounded-xl border border-emerald-500/30">
                                        <p className="text-emerald-400 font-bold mb-2 flex items-center gap-2">
                                            <i className="fa-solid fa-check-circle"></i> { { ru: 'Решение Клиники (ИИ)', uz: 'Klinika (AI) yechimi', en: 'Clinic (AI) solution' }[lang] || 'Klinika (AI) yechimi' }
                                        </p>
                                        <p className="text-emerald-300/90 leading-relaxed">{currentQ.answer}</p>
                                    </div>
                                    
                                    <div className="pt-2">
                                        <p className="text-center text-slate-400 text-sm mb-3">{ { ru: 'Оцените себя:', uz: 'O\'z-o\'zingizni baholang:', en: 'Self-evaluate:' }[lang] || 'O\'z-o\'zingizni baholang:' }</p>
                                        <div className="flex flex-col sm:flex-row gap-3">
                                            <button onClick={() => { handleNext(); }} className="flex-1 py-3.5 bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 font-bold rounded-xl transition-colors">
                                                <i className="fa-solid fa-xmark mr-2 text-rose-400"></i> { { ru: 'Неправильно / Частично', uz: 'Noto\'g\'ri / Chala', en: 'Incorrect / Partial' }[lang] || 'Noto\'g\'ri / Chala' }
                                            </button>
                                            <button onClick={() => { 
                                                const newScore = score + 1;
                                                setScore(newScore);
                                                updateScoreInFirebase(newScore);
                                                handleNext(); 
                                            }} className="flex-1 py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-xl transition-transform hover:-translate-y-0.5 shadow-lg shadow-emerald-500/25">
                                                <i className="fa-solid fa-check mr-2"></i> { { ru: 'Я решил правильно (+1 балл)', uz: 'To\'g\'ri yechdim (+1 ball)', en: 'I solved it correctly (+1 point)' }[lang] || 'To\'g\'ri yechdim (+1 ball)' }
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="space-y-2 sm:space-y-3">
                            {currentQ.options && currentQ.options.map((option, idx) => {
                                let btnClass = "w-full text-left p-4 rounded-xl border-2 font-semibold transition-all text-sm sm:text-base cursor-pointer ";
                                if (!isAnswered) {
                                    btnClass += selectedOption === idx
                                        ? "border-blue-500 bg-blue-500/10 text-white"
                                        : "border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-500 hover:bg-slate-700";
                                } else {
                                    if (idx === currentQ.answer) btnClass += "border-emerald-500 bg-emerald-500/10 text-emerald-400";
                                    else if (idx === selectedOption) btnClass += "border-rose-500 bg-rose-500/10 text-rose-400";
                                    else btnClass += "border-slate-800 bg-slate-800 text-slate-600 opacity-40";
                                }

                                return (
                                    <button key={idx} disabled={isAnswered} onClick={() => handleOptionSelect(idx)} className={btnClass}>
                                        <span className="mr-2 text-slate-500 font-black">{String.fromCharCode(65 + idx)}.</span> {option}
                                        {isAnswered && idx === currentQ.answer && <i className="fa-solid fa-check float-right text-emerald-400 mt-1"></i>}
                                        {isAnswered && idx === selectedOption && idx !== currentQ.answer && <i className="fa-solid fa-xmark float-right text-rose-400 mt-1"></i>}
                                    </button>
                                );
                            })}

                            {isAnswered && currentQ.explanation && (
                                <div className="p-4 sm:p-6 bg-slate-800 rounded-xl border border-slate-700 animate-[fadeIn_0.4s_ease-out] mt-4">
                                    <h4 className="font-bold text-blue-400 mb-2 text-sm"><i className="fa-solid fa-robot mr-2"></i> { { ru: 'Объяснение Клиники (ИИ):', uz: 'Klinika (AI) Izohi:', en: 'Clinic (AI) Explanation:' }[lang] || 'Klinika (AI) Izohi:' }</h4>
                                    <p className="text-slate-300 leading-relaxed text-xs sm:text-sm">{currentQ.explanation}</p>
                                    <button onClick={handleNext} className="mt-4 w-full sm:w-auto px-6 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-lg transition-colors text-sm">
                                        {currentQuestion + 1 < quizData.length ? <>{ { ru: 'Следующий этап', uz: 'Keyingi bosqich', en: 'Next stage' }[lang] || 'Keyingi bosqich' } <i className="fa-solid fa-arrow-right ml-1"></i></> : ({ ru: 'Завершить', uz: 'Yakunlash', en: 'Finish' }[lang] || 'Yakunlash')}
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Right Sidebar — only on large screens */}
            <div className="w-72 bg-slate-800 border-l border-slate-700 p-5 hidden lg:flex flex-col">
                <h3 className="font-bold text-white mb-4 uppercase tracking-widest text-xs flex items-center gap-2">
                    <i className="fa-solid fa-tower-broadcast text-rose-500 animate-pulse"></i> { { ru: 'Живой Рейтинг', uz: 'Jonli Reyting', en: 'Live Leaderboard' }[lang] || 'Jonli Reyting' }
                </h3>
                
                <div className="space-y-3 flex-1 overflow-y-auto">
                    {leaderboard.length > 0 ? (
                        [...leaderboard].sort((a,b) => b.score - a.score).map((player, idx) => (
                            <div key={idx} className={`p-3 rounded-xl border flex justify-between items-center ${player.name === userName ? 'border-blue-500 bg-blue-500/5' : 'border-slate-700 bg-slate-900/50'}`}>
                                <div>
                                    <div className={`font-bold text-sm ${player.name === userName ? 'text-blue-400' : 'text-slate-300'}`}>
                                        #{idx+1} {player.name}
                                    </div>
                                    <div className="text-[10px] text-slate-500">{player.status}</div>
                                </div>
                                <div className="text-lg font-black text-emerald-400">{player.score}</div>
                            </div>
                        ))
                    ) : (
                        <div className="text-center py-8 text-slate-600 italic text-sm">{ { ru: 'Рейтинг загружается...', uz: 'Reyting yuklanmoqda...', en: 'Loading leaderboard...' }[lang] || 'Reyting yuklanmoqda...' }</div>
                    )}
                </div>

                <div className="mt-4 p-3 bg-slate-900 rounded-xl border border-slate-700">
                    <div className="text-[10px] text-slate-400 font-bold mb-2">{ { ru: 'Соотношение группы', uz: 'Guruh nisbati', en: 'Group ratio' }[lang] || 'Guruh nisbati' }</div>
                    <div className="w-full bg-slate-800 rounded-full h-1.5">
                        <div className="bg-gradient-to-r from-blue-500 to-emerald-500 h-1.5 rounded-full w-[85%]"></div>
                    </div>
                    <div className="text-[10px] text-right text-slate-400 mt-1">85%</div>
                </div>
            </div>

            {/* Mobile bottom leaderboard strip */}
            {leaderboard.length > 0 && (
                <div className="lg:hidden border-t border-slate-800 bg-slate-900 px-4 py-2 flex items-center gap-3 overflow-x-auto">
                    <span className="text-[10px] text-slate-500 uppercase font-bold shrink-0">
                        <i className="fa-solid fa-trophy text-yellow-500 mr-1"></i>Top:
                    </span>
                    {[...leaderboard].sort((a,b) => b.score - a.score).slice(0, 5).map((player, idx) => (
                        <div key={idx} className={`shrink-0 flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-bold ${player.name === userName ? 'bg-blue-500/20 text-blue-400' : 'bg-slate-800 text-slate-400'}`}>
                            <span>#{idx+1}</span>
                            <span>{player.name.split(' ')[0]}</span>
                            <span className="text-emerald-400">{player.score}</span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

export default QuizTaking;

