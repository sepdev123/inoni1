import { AlignCenter, AlignLeft, AlignRight, Bold, ImagePlus, Italic, Link2, List, ListOrdered, PanelBottom, PanelTop, Table2, Underline } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const toolButton = 'inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-slate-600 transition hover:border-cyan-300 hover:bg-cyan-50 hover:text-cyan-800 disabled:opacity-40';

export default function RichTextEditor({
    value = '',
    onChange,
    disabled = false,
    minHeight = 320,
    label = 'Lesson content',
    pageBackground = '#ffffff',
    pageMargin = 'normal',
}) {
    const editorRef = useRef(null);
    const imageInputRef = useRef(null);
    const [selectedImage, setSelectedImage] = useState(null);
    const [editorError, setEditorError] = useState('');
    const [tableRows, setTableRows] = useState('3');
    const [tableColumns, setTableColumns] = useState('3');

    useEffect(() => {
        if (editorRef.current && editorRef.current.innerHTML !== value) {
            editorRef.current.innerHTML = value || '';
        }
    }, [value]);

    const run = (command, argument = null) => {
        if (!editorRef.current || disabled) return;
        editorRef.current.focus();
        document.execCommand(command, false, argument);
        onChange?.(editorRef.current.innerHTML);
    };

    const addLink = () => {
        const url = window.prompt('Enter the link URL (https://...)');
        if (!url) return;
        try {
            const parsed = new URL(url);
            if (parsed.protocol !== 'https:') {
                setEditorError('Use a secure HTTPS link.');
                return;
            }
        } catch {
            setEditorError('Enter a valid HTTPS link.');
            return;
        }
        setEditorError('');
        run('createLink', url);
    };

    const insertImage = async (event) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        setEditorError('');
        if (!file.type.startsWith('image/')) {
            setEditorError('Choose a valid image file.');
            return;
        }
        if (file.size > 8 * 1024 * 1024) {
            setEditorError('Choose an image smaller than 8 MB.');
            return;
        }
        try {
            const dataUrl = await new Promise((resolve, reject) => {
                const source = URL.createObjectURL(file);
                const image = new Image();
                image.onload = () => {
                    const scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
                    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
                    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
                    URL.revokeObjectURL(source);
                    let quality = 0.72;
                    let compressed = canvas.toDataURL('image/jpeg', quality);
                    while (compressed.length > 180_000 && quality > 0.4) {
                        quality -= 0.08;
                        compressed = canvas.toDataURL('image/jpeg', quality);
                    }
                    resolve(compressed);
                };
                image.onerror = () => { URL.revokeObjectURL(source); reject(new Error('Unable to read the selected image.')); };
                image.src = source;
            });
            run('insertImage', String(dataUrl));
        } catch (error) {
            setEditorError(error.message || 'Unable to insert the selected image.');
        }
    };

    const updateSelectedImage = (event) => {
        const image = editorRef.current?.querySelector(`[data-editor-image="${selectedImage}"]`);
        if (!image) return;
        image.style.width = `${event.target.value}%`;
        image.style.height = 'auto';
        onChange?.(editorRef.current.innerHTML);
    };

    const insertTable = () => {
        const rows = Number(tableRows);
        const columns = Number(tableColumns);
        const table = `<table style="width:100%;border-collapse:collapse"><tbody>${Array.from({ length: rows }, () => `<tr>${Array.from({ length: columns }, () => '<td style="border:1px solid #94a3b8;padding:8px"><br></td>').join('')}</tr>`).join('')}</tbody></table><p><br></p>`;
        setEditorError('');
        run('insertHTML', table);
    };

    const transformSelection = (transform) => {
        const selectedText = window.getSelection()?.toString();
        if (!selectedText) {
            setEditorError('Select some text first.');
            return;
        }
        setEditorError('');
        run('insertText', transform(selectedText));
    };

    return (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-50 p-2" role="toolbar" aria-label={`${label} formatting`}>
                <button type="button" className={toolButton} onClick={() => run('bold')} disabled={disabled} aria-label="Bold"><Bold size={16} /></button>
                <button type="button" className={toolButton} onClick={() => run('italic')} disabled={disabled} aria-label="Italic"><Italic size={16} /></button>
                <button type="button" className={toolButton} onClick={() => run('underline')} disabled={disabled} aria-label="Underline"><Underline size={16} /></button>
                <button type="button" className={toolButton} onClick={() => transformSelection((text) => text.toUpperCase())} disabled={disabled} aria-label="Uppercase selection">AA</button>
                <button type="button" className={toolButton} onClick={() => transformSelection((text) => text.toLowerCase())} disabled={disabled} aria-label="Lowercase selection">aa</button>
                <label className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600">
                    Heading
                    <select aria-label="Heading level" defaultValue="p" onChange={(event) => run('formatBlock', event.target.value)} disabled={disabled} className="max-w-24 bg-transparent text-xs outline-none">
                        <option value="p">Paragraph</option>
                        {[1, 2, 3, 4, 5, 6].map((level) => <option key={level} value={`h${level}`}>H{level}</option>)}
                    </select>
                </label>
                <span className="mx-1 h-6 w-px bg-slate-200" />
                <button type="button" className={toolButton} onClick={() => run('insertUnorderedList')} disabled={disabled} aria-label="Bulleted list"><List size={16} /></button>
                <button type="button" className={toolButton} onClick={() => run('insertOrderedList')} disabled={disabled} aria-label="Numbered list"><ListOrdered size={16} /></button>
                <span className="mx-1 h-6 w-px bg-slate-200" />
                <button type="button" className={toolButton} onClick={() => run('justifyLeft')} disabled={disabled} aria-label="Align left"><AlignLeft size={16} /></button>
                <button type="button" className={toolButton} onClick={() => run('justifyCenter')} disabled={disabled} aria-label="Align center"><AlignCenter size={16} /></button>
                <button type="button" className={toolButton} onClick={() => run('justifyRight')} disabled={disabled} aria-label="Align right"><AlignRight size={16} /></button>
                <button type="button" className={toolButton} onClick={addLink} disabled={disabled} aria-label="Insert link"><Link2 size={16} /></button>
                <button type="button" className={toolButton} onClick={() => run('insertHTML', '<header style="border-bottom:1px solid #94a3b8;padding:8px 0"><p>Header</p></header><p><br></p>')} disabled={disabled} aria-label="Insert header"><PanelTop size={16} /></button>
                <button type="button" className={toolButton} onClick={() => run('insertHTML', '<footer style="border-top:1px solid #94a3b8;padding:8px 0"><p>Footer</p></footer><p><br></p>')} disabled={disabled} aria-label="Insert footer"><PanelBottom size={16} /></button>
                <label className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600">
                    Size
                    <select aria-label="Font size" defaultValue="3" onChange={(event) => run('fontSize', event.target.value)} disabled={disabled} className="max-w-20 bg-transparent text-xs outline-none">
                        <option value="1">8 pt</option>
                        <option value="2">10 pt</option>
                        <option value="3">12 pt</option>
                        <option value="4">14 pt</option>
                        <option value="5">18 pt</option>
                        <option value="6">24 pt</option>
                        <option value="7">36 pt</option>
                    </select>
                </label>
                <label className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600">
                    Font
                    <select aria-label="Font family" defaultValue="Arial" onChange={(event) => run('fontName', event.target.value)} disabled={disabled} className="max-w-28 bg-transparent text-xs outline-none">
                        {['Arial', 'Calibri', 'Cambria', 'Comic Sans MS', 'Courier New', 'Georgia', 'Helvetica', 'Impact', 'Palatino Linotype', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'].map((font) => <option key={font} value={font}>{font}</option>)}
                    </select>
                </label>
                <label className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600">
                    Text
                    <input type="color" aria-label="Text color" defaultValue="#334155" onChange={(event) => run('foreColor', event.target.value)} disabled={disabled} className="h-6 w-6 cursor-pointer border-0 bg-transparent p-0" />
                </label>
                <label className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600">
                    Highlight
                    <input type="color" aria-label="Text background color" defaultValue="#fff59d" onChange={(event) => run('hiliteColor', event.target.value)} disabled={disabled} className="h-6 w-6 cursor-pointer border-0 bg-transparent p-0" />
                </label>
                <label className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600">
                    Table
                    <select aria-label="Table rows" value={tableRows} onChange={(event) => setTableRows(event.target.value)} className="max-w-14 bg-transparent text-xs outline-none" disabled={disabled}>
                        {[1, 2, 3, 4, 5, 6, 8, 10, 15, 20].map((rows) => <option key={rows} value={rows}>{rows}r</option>)}
                    </select>
                    <select aria-label="Table columns" value={tableColumns} onChange={(event) => setTableColumns(event.target.value)} className="max-w-14 bg-transparent text-xs outline-none" disabled={disabled}>
                        {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((columns) => <option key={columns} value={columns}>{columns}c</option>)}
                    </select>
                    <button type="button" onClick={insertTable} disabled={disabled} aria-label="Insert table"><Table2 size={15} /></button>
                </label>
                <button type="button" className={toolButton} onClick={() => run('insertHTML', '<div style="page-break-before:always;break-before:page"></div><p><br></p>')} disabled={disabled} aria-label="Insert page break">Page break</button>
                <button type="button" className={toolButton} onClick={() => imageInputRef.current?.click()} disabled={disabled} aria-label="Insert image"><ImagePlus size={16} /></button>
                <input ref={imageInputRef} type="file" accept="image/*" onChange={(event) => void insertImage(event)} className="hidden" />
            </div>
            {selectedImage && (
                <div className="flex items-center gap-3 border-b border-cyan-100 bg-cyan-50 px-3 py-2 text-xs text-cyan-900">
                    <span className="font-semibold">Image width</span>
                    <input type="range" min="20" max="100" defaultValue="70" onChange={updateSelectedImage} className="w-40 accent-cyan-700" />
                    <button type="button" onClick={() => setSelectedImage(null)} className="ml-auto font-bold">Done</button>
                </div>
            )}
            {editorError && <p role="alert" className="border-b border-rose-100 bg-rose-50 px-3 py-2 text-xs text-rose-700">{editorError}</p>}
            <div
                ref={editorRef}
                contentEditable={!disabled}
                suppressContentEditableWarning
                role="textbox"
                aria-label={label}
                aria-multiline="true"
                onInput={() => onChange?.(editorRef.current?.innerHTML || '')}
                onClick={(event) => {
                    const image = event.target.closest('img');
                    if (!image) {
                        setSelectedImage(null);
                        return;
                    }
                    const id = String(Date.now());
                    image.dataset.editorImage = id;
                    image.style.maxWidth = '100%';
                    image.style.height = 'auto';
                    image.style.cursor = 'pointer';
                    setSelectedImage(id);
                }}
                className="lesson-rich-editor prose prose-slate max-w-none overflow-y-auto px-4 py-3 text-sm leading-7 text-slate-700 outline-none focus:ring-2 focus:ring-inset focus:ring-cyan-100 [&_img]:my-2 [&_img]:h-auto [&_img]:max-w-full [&_table]:my-3 [&_table]:w-full [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-50 [&_th]:p-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6"
                style={{
                    minHeight,
                    backgroundColor: pageBackground,
                    padding: pageMargin === 'wide' ? '72px 76px' : pageMargin === 'narrow' ? '24px 28px' : '48px 52px',
                }}
                data-placeholder="Write here. Format text, add lists, insert a table or image..."
            />
            <div className="border-t border-slate-100 px-3 py-2 text-[10px] text-slate-400">Headings, fonts, text and highlight colors, tables, lists, alignment, links, and resizable images are supported.</div>
        </section>
    );
}
