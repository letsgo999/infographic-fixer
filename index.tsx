
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import { GoogleGenAI } from "@google/genai";

// PDF.js CDN (Global scope에서 사용)
const PDFJS_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const MAX_CHAR_LIMIT = 300; // 글자 수 제한 설정

interface SelectionArea {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface HistoryState {
  selections: SelectionArea[];
  replacements: { [key: number]: string };
}

function App() {
  const [image, setImage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [selections, setSelections] = useState<SelectionArea[]>([]);
  const [replacements, setReplacements] = useState<{ [key: number]: string }>({});
  const [resultImage, setResultImage] = useState<string | null>(null);
  const [hasApiKey, setHasApiKey] = useState(false);

  // Undo/Redo History States
  const [history, setHistory] = useState<HistoryState[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);

  // PDF 관련 상태
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [currentPageNum, setCurrentPageNum] = useState(1);
  const [numPages, setNumPages] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawing = useRef(false);
  const startPos = useRef({ x: 0, y: 0 });

  useEffect(() => {
    checkApiKey();
    const script = document.createElement('script');
    script.src = PDFJS_SRC;
    script.onload = () => {
      (window as any).pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_SRC;
    };
    document.head.appendChild(script);
  }, []);

  // History management helper
  const pushToHistory = useCallback((newSelections: SelectionArea[], newReplacements: { [key: number]: string }) => {
    const newState: HistoryState = {
      selections: JSON.parse(JSON.stringify(newSelections)),
      replacements: { ...newReplacements },
    };

    setHistory((prev) => {
      const truncated = prev.slice(0, historyIndex + 1);
      const updated = [...truncated, newState];
      // Limit history size to 50 steps
      if (updated.length > 50) return updated.slice(1);
      return updated;
    });
    setHistoryIndex((prev) => {
      const newIdx = Math.min(prev + 1, 49);
      return newIdx;
    });
  }, [historyIndex]);

  const undo = () => {
    if (historyIndex > 0) {
      const prevState = history[historyIndex - 1];
      setSelections(prevState.selections);
      setReplacements(prevState.replacements);
      setHistoryIndex(historyIndex - 1);
    } else if (historyIndex === 0) {
      // Revert to initial empty state
      setSelections([]);
      setReplacements({});
      setHistoryIndex(-1);
    }
  };

  const redo = () => {
    if (historyIndex < history.length - 1) {
      const nextState = history[historyIndex + 1];
      setSelections(nextState.selections);
      setReplacements(nextState.replacements);
      setHistoryIndex(historyIndex + 1);
    }
  };

  const checkApiKey = async () => {
    if (window.aistudio?.hasSelectedApiKey) {
      const selected = await window.aistudio.hasSelectedApiKey();
      setHasApiKey(selected);
    }
  };

  const handleOpenKeySelector = async () => {
    if (window.aistudio?.openSelectKey) {
      await window.aistudio.openSelectKey();
      setHasApiKey(true);
    }
  };

  const renderPdfPage = async (pdf: any, pageNum: number) => {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.height = viewport.height;
    canvas.width = viewport.width;
    await page.render({ canvasContext: context, viewport: viewport }).promise;
    
    setImage(canvas.toDataURL('image/png'));
    setResultImage(null);
    setSelections([]);
    setReplacements({});
    setHistory([]);
    setHistoryIndex(-1);
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || file.type !== 'application/pdf') return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      const typedArray = new Uint8Array(event.target?.result as ArrayBuffer);
      const pdf = await (window as any).pdfjsLib.getDocument(typedArray).promise;
      setPdfDoc(pdf);
      setNumPages(pdf.numPages);
      setCurrentPageNum(1);
      await renderPdfPage(pdf, 1);
    };
    reader.readAsArrayBuffer(file);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfDoc(null);
    
    const reader = new FileReader();
    reader.onload = (event) => {
      setImage(event.target?.result as string);
      setResultImage(null);
      setSelections([]);
      setReplacements({});
      setHistory([]);
      setHistoryIndex(-1);
    };
    reader.readAsDataURL(file);
  };

  const handlePageChange = async (newPageNum: number) => {
    if (newPageNum < 1 || newPageNum > numPages || !pdfDoc) return;
    setCurrentPageNum(newPageNum);
    await renderPdfPage(pdfDoc, newPageNum);
  };

  const drawImageAndSelection = () => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.onload = () => {
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);

      selections.forEach((sel, index) => {
        const num = index + 1;
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 4;
        ctx.strokeRect(sel.x, sel.y, sel.w, sel.h);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.1)';
        ctx.fillRect(sel.x, sel.y, sel.w, sel.h);

        const tagSize = 30;
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(sel.x + sel.w - tagSize, sel.y, tagSize, tagSize);
        ctx.fillStyle = 'white';
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(num.toString(), sel.x + sel.w - tagSize / 2, sel.y + tagSize / 2);
      });
    };
    img.src = image;
  };

  useEffect(() => {
    drawImageAndSelection();
  }, [image, selections]);

  const getCanvasCoords = (e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  };

  const onMouseDown = (e: React.MouseEvent) => {
    if (isProcessing) return;
    isDrawing.current = true;
    const pos = getCanvasCoords(e);
    startPos.current = pos;
    
    const newId = Date.now();
    setSelections(prev => [...prev, { id: newId, x: pos.x, y: pos.y, w: 0, h: 0 }]);
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!isDrawing.current) return;
    const currentPos = getCanvasCoords(e);
    
    setSelections(prev => {
      const updated = [...prev];
      const last = updated[updated.length - 1];
      if (last) {
        last.x = Math.min(startPos.current.x, currentPos.x);
        last.y = Math.min(startPos.current.y, currentPos.y);
        last.w = Math.abs(currentPos.x - startPos.current.x);
        last.h = Math.abs(currentPos.y - startPos.current.y);
      }
      return updated;
    });
  };

  const onMouseUp = () => {
    if (isDrawing.current) {
      isDrawing.current = false;
      pushToHistory(selections, replacements);
    }
  };

  const updateReplacement = (id: number, text: string) => {
    if (text.length > MAX_CHAR_LIMIT) return; // 글자 수 제한 체크
    setReplacements(prev => ({ ...prev, [id]: text }));
  };

  const handleReplacementBlur = (id: number) => {
    // Only push to history if the current state differs from the last history state
    const lastHistoryState = history[historyIndex];
    if (!lastHistoryState || lastHistoryState.replacements[id] !== replacements[id]) {
      pushToHistory(selections, replacements);
    }
  };

  const removeSelection = (id: number) => {
    const newSelections = selections.filter(s => s.id !== id);
    const newReplacements = { ...replacements };
    delete newReplacements[id];
    setSelections(newSelections);
    setReplacements(newReplacements);
    pushToHistory(newSelections, newReplacements);
  };

  const handleRestore = async () => {
    const canvas = canvasRef.current;
    if (!image || selections.length === 0 || !canvas) {
      alert("영역을 선택해주세요.");
      return;
    }

    const hasTexts = Object.values(replacements).some(t => (t as string).trim() !== "");
    if (!hasTexts) {
      alert("최소 한 곳 이상의 복원 텍스트를 입력해주세요.");
      return;
    }

    setIsProcessing(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const base64Data = image.split(',')[1];
      
      const areasPrompt = selections.map((sel, idx) => {
        const text = replacements[sel.id] || "";
        const normX = Math.round((sel.x / canvas.width) * 1000);
        const normY = Math.round((sel.y / canvas.height) * 1000);
        const normW = Math.round((sel.w / canvas.width) * 1000);
        const normH = Math.round((sel.h / canvas.height) * 1000);
        return `[TARGET AREA ${idx + 1}]
- Normalized Coordinates: X=${normX}, Y=${normY}, W=${normW}, H=${normH}
- Replacement Text: "${text}"
- SPECIAL ACTION: The original area may contain duplicated/repeated lines. You MUST ERASE ALL redundant content and replace it with EXACTLY "${text}". Ensure no double-lines or ghosts remain.`;
      }).join('\n\n');

      const prompt = `
        TASK: HIGH-PRECISION MULTI-AREA IMAGE INPAINTING
        
        You are fixing a slide with text errors (broken characters, duplicated lines).
        You MUST apply changes to ALL ${selections.length} areas specified below simultaneously in a single image output.

        ${areasPrompt}

        STRICT QUALITY CONTROL RULES:
        1. **CLEAN SLATE**: For each box, first completely erase everything to match the solid background color. This is critical for fixing duplication errors.
        2. **TYPOGRAPHY MATCH**: Detect the font (Gothic/Serif), style (Bold/Normal), size, and color used in adjacent correct areas and match it perfectly.
        3. **FLAWLESS BLENDING**: No borders, no artifacts, no shadow boxes.
        4. **FULL COVERAGE**: Ensure you address every single coordinate box mentioned.
      `;

      const response = await ai.models.generateContent({
        model: 'gemini-3-pro-image-preview',
        contents: {
          parts: [
            { inlineData: { data: base64Data, mimeType: 'image/png' } },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingBudget: 16000 }
        }
      });

      let foundImage = false;
      for (const part of response.candidates?.[0]?.content?.parts || []) {
        if (part.inlineData) {
          setResultImage(`data:image/png;base64,${part.inlineData.data}`);
          foundImage = true;
          break;
        }
      }

      if (!foundImage) {
        alert("AI가 이미지를 생성하지 못했습니다. 입력한 텍스트가 너무 길거나 정책에 위반되는지 확인해주세요.");
      }
    } catch (error) {
      console.error(error);
      alert("처리 중 오류가 발생했습니다. 유료 API 키 설정을 확인해주세요.");
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 p-6 font-sans text-gray-900">
      <header className="max-w-7xl mx-auto mb-6 flex flex-col md:flex-row justify-between items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-indigo-700 tracking-tight">AI 슬라이드 멀티 복구 엔진</h1>
          <p className="text-gray-500 font-medium">여러 구역의 중복된 문장을 한 번에 완벽하게 복원하세요.</p>
        </div>
        {!hasApiKey && (
          <button 
            onClick={handleOpenKeySelector}
            className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2 rounded-full font-medium shadow-md transition-all active:scale-95"
          >
            API 키 설정 (유료 계정)
          </button>
        )}
      </header>

      <main className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-4 gap-6 h-[85vh]">
        {/* Sidebar */}
        <aside className="lg:col-span-1 overflow-y-auto pr-2 custom-scrollbar bg-white rounded-3xl p-5 border border-gray-100 shadow-sm space-y-5">
          <div className="space-y-5">
            <section>
              <h2 className="text-sm font-bold uppercase tracking-wider text-gray-400 mb-3">파일 업로드</h2>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col items-center justify-center border-2 border-dashed border-indigo-100 rounded-xl p-3 cursor-pointer hover:bg-indigo-50 transition-colors">
                  <span className="text-indigo-600 font-bold text-xs text-center">📄 PDF</span>
                  <input type="file" accept="application/pdf" onChange={handlePdfUpload} className="hidden" />
                </label>
                <label className="flex flex-col items-center justify-center border-2 border-dashed border-purple-100 rounded-xl p-3 cursor-pointer hover:bg-purple-50 transition-colors">
                  <span className="text-purple-600 font-bold text-xs text-center">🖼️ 이미지</span>
                  <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                </label>
              </div>
            </section>

            {/* Undo / Redo Controls */}
            <section>
              <h2 className="text-sm font-bold uppercase tracking-wider text-gray-400 mb-2">편집 도구</h2>
              <div className="flex gap-2">
                <button 
                  onClick={undo} 
                  disabled={historyIndex < 0}
                  title="실행 취소"
                  className="flex-1 flex items-center justify-center gap-1 py-2 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"/></svg>
                  Undo
                </button>
                <button 
                  onClick={redo} 
                  disabled={historyIndex >= history.length - 1}
                  title="다시 실행"
                  className="flex-1 flex items-center justify-center gap-1 py-2 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                >
                  Redo
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 10h-10a8 8 0 00-8 8v2m18-18l-6 6m6-6l-6-6"/></svg>
                </button>
              </div>
            </section>

            {pdfDoc && (
              <section>
                <h2 className="text-sm font-bold uppercase tracking-wider text-gray-400 mb-2">페이지 탐색</h2>
                <div className="flex items-center justify-between gap-2">
                  <button onClick={() => handlePageChange(currentPageNum - 1)} disabled={currentPageNum <= 1} className="p-2 bg-gray-100 rounded-lg disabled:opacity-30">◀</button>
                  <span className="font-bold text-indigo-700">{currentPageNum} / {numPages}</span>
                  <button onClick={() => handlePageChange(currentPageNum + 1)} disabled={currentPageNum >= numPages} className="p-2 bg-gray-100 rounded-lg disabled:opacity-30">▶</button>
                </div>
              </section>
            )}

            <section className="space-y-4">
              <h2 className="text-sm font-bold uppercase tracking-wider text-gray-400">복원 설정</h2>
              {selections.length === 0 && (
                <p className="text-xs text-gray-400 text-center py-8 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
                  수정 영역을 지정하세요.
                </p>
              )}
              {selections.map((sel, index) => {
                const currentLength = (replacements[sel.id] || "").length;
                return (
                  <div key={sel.id} className="relative p-3 bg-gray-50 rounded-2xl border border-gray-200 animate-in slide-in-from-left-2 duration-300">
                    <div className="flex justify-between items-center mb-1">
                      <div className="flex items-center gap-2">
                        <span className="bg-indigo-600 text-white w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shadow-sm">
                          {index + 1}
                        </span>
                        <span className="text-[10px] font-bold text-gray-400 uppercase">AREA MAPPING</span>
                      </div>
                      <button onClick={() => removeSelection(sel.id)} className="text-gray-400 hover:text-red-500 transition-colors">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                    <textarea
                      placeholder={`Enter corrected text here`}
                      value={replacements[sel.id] || ""}
                      maxLength={MAX_CHAR_LIMIT}
                      onChange={(e) => updateReplacement(sel.id, e.target.value)}
                      onBlur={() => handleReplacementBlur(sel.id)}
                      className="w-full p-2 text-xs border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none h-20 resize-none bg-white shadow-inner"
                    />
                    <div className={`text-[9px] text-right mt-1 font-mono ${currentLength >= MAX_CHAR_LIMIT ? 'text-red-500 font-bold' : 'text-gray-400'}`}>
                      {currentLength} / {MAX_CHAR_LIMIT}
                    </div>
                  </div>
                );
              })}
            </section>

            <div className="space-y-2 pb-6">
              <button
                onClick={handleRestore}
                disabled={isProcessing || !image || selections.length === 0}
                className={`w-full py-4 rounded-2xl font-bold text-white shadow-lg transition-all active:scale-95 ${
                  isProcessing || !image || selections.length === 0
                    ? 'bg-gray-300 cursor-not-allowed'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {isProcessing ? '처리 중...' : '선택 영역 모두 복원'}
              </button>
              
              {selections.length > 0 && !isProcessing && (
                <button onClick={() => { setSelections([]); setReplacements({}); setHistory([]); setHistoryIndex(-1); }} className="w-full py-1 text-[10px] font-medium text-gray-400 hover:text-red-500 transition-colors uppercase">
                  CLEAR ALL
                </button>
              )}
            </div>
          </div>
        </aside>

        {/* Content Section - Compact Layout */}
        <section className="lg:col-span-3 h-full overflow-y-auto custom-scrollbar flex flex-col gap-1">
          {/* Source Canvas */}
          <div className="bg-white p-3 rounded-3xl shadow-inner border border-gray-200 flex justify-center items-start bg-grid min-h-[400px]">
            {!image ? (
              <div className="py-20 text-gray-400 flex flex-col items-center">
                <div className="w-16 h-16 bg-indigo-50 rounded-full flex items-center justify-center mb-4">
                  <svg className="w-8 h-8 text-indigo-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                </div>
                <p className="text-sm font-bold text-gray-500">파일을 업로드하고 수정 영역을 드래그하세요.</p>
              </div>
            ) : (
              <div className="relative">
                <canvas
                  ref={canvasRef}
                  onMouseDown={onMouseDown}
                  onMouseMove={onMouseMove}
                  onMouseUp={onMouseUp}
                  className="cursor-crosshair shadow-lg rounded-sm"
                  style={{ maxWidth: '100%', height: 'auto' }}
                />
                {isProcessing && (
                  <div className="absolute inset-0 bg-white/40 backdrop-blur-sm flex items-center justify-center z-50 rounded-sm">
                    <div className="bg-white p-6 rounded-3xl shadow-2xl flex flex-col items-center border border-indigo-50">
                      <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
                      <p className="mt-4 font-bold text-indigo-700 text-sm">복원 중...</p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Quick Tips - Placed right under the source image */}
          {image && (
            <div className="px-4 py-2 flex items-center gap-4 text-[11px] text-gray-400 font-medium">
               <span className="flex items-center gap-1"><span className="text-indigo-500">💡</span> 중복된 문장은 여유있게 큰 박스로 선택하세요.</span>
               <span className="hidden md:inline">|</span>
               <span>※ 시각 레이아웃 1000x1000 정밀 매핑 적용됨.</span>
            </div>
          )}

          {/* Restoration Result - No large gap */}
          {resultImage && !isProcessing && (
            <div className="bg-white p-6 rounded-3xl shadow-xl border-2 border-green-500 animate-in fade-in slide-in-from-bottom-2 duration-500 mb-6">
              <div className="flex justify-between items-center mb-3">
                <h3 className="text-lg font-black text-green-700 flex items-center">
                  <span className="mr-2 p-1 bg-green-100 rounded-lg">✨</span> 최종 복원 결과
                </h3>
                <div className="flex gap-2">
                  <a
                    href={resultImage}
                    download={`restored_page_${currentPageNum}.png`}
                    className="px-4 py-1.5 bg-green-500 hover:bg-green-600 text-white text-xs font-bold rounded-full shadow-sm transition-colors"
                  >
                    이미지 다운로드
                  </a>
                </div>
              </div>
              <div className="bg-gray-100 p-1.5 rounded-2xl">
                <img src={resultImage} alt="Restored Result" className="w-full rounded-xl shadow-sm border border-gray-200" />
              </div>
            </div>
          )}
        </section>
      </main>

      <style>{`
        .bg-grid {
          background-color: #f8fafc;
          background-image: radial-gradient(#e2e8f0 1.2px, transparent 1.2px);
          background-size: 32px 32px;
        }
        .custom-scrollbar::-webkit-scrollbar {
          width: 5px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #e2e8f0;
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #cbd5e1;
        }
      `}</style>
    </div>
  );
}

const root = createRoot(document.getElementById('root')!);
root.render(<App />);
