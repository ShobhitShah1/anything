import React, { useState, useEffect, useMemo, useRef, useCallback, useId } from 'react';
import { useIsPresent } from 'framer-motion';
import { useCardExpansion } from '../hooks/useCardExpansion';
import {
  X,
  Pin,
  Upload,
  Check,
  Sparkles,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Link2,
  Clipboard,
  AlertCircle,
  Loader2,
  CheckSquare,
  Square,
  Plus,
  Trash2,
  RefreshCw,
  Edit3,
  FileText,
  Code2,
  FileCode2,
  Lock,
  KeyRound,
  Globe,
  MessageSquare,
  ChevronDown,
  Hash,
} from 'lucide-react';
import { ItemType, SavedItem, Folder, ChecklistItem } from '../types';
import { sound } from '../utils/sound';
import { parseSocialUrl, getFolderAppKey } from '../utils/storage';
import { FolderAppIcon } from './FolderAppIcon';
import { ImageCarousel, type CarouselPhoto } from './ImageCarousel';
import {
  fetchLinkPreview,
  getImmediateLinkPreview,
  LinkPreviewData,
  normalizeUrl,
  isDirectImageUrl,
} from '../utils/fetchPreview';
import {
  findDuplicateItem,
  readClipboardSafely,
  autoDetectClipboardContent,
  suggestClipboardTags,
} from '../utils/clipboard';
import { CODE_EXTENSION_BY_LANGUAGE, languageFromPath } from '../utils/codeFormat';
import {
  readLocalCredential,
  saveLocalCredential,
  deleteLocalCredential,
} from '../utils/localCredentials';
import { MarkdownRenderer } from './MarkdownRenderer';
import { FolderDropdown } from './FolderDropdown';

interface CaptureSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (item: SavedItem, enrichPreview?: boolean, isEdit?: boolean) => void;
  existingItems: SavedItem[];
  folders: Folder[];
  onCreateFolder?: (name: string) => Folder;
  isDark?: boolean;
  initialType?: ItemType;
  initialFolderId?: string;
  initialContent?: string;
  initialTitle?: string;
  editingItem?: SavedItem | null;
}

type CodeFileDraft = { id: string; path: string; code: string; language: string };

function generateSecurePassword(length = 20, includeSymbols = true, includeNumbers = true): string {
  const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const numbers = '0123456789';
  const symbols = '!@#$%^&*()_+-=[]{}|;:,.<>?';
  let chars = letters;
  if (includeNumbers) chars += numbers;
  if (includeSymbols) chars += symbols;

  const array = new Uint32Array(length);
  crypto.getRandomValues(array);
  return Array.from(array, (x) => chars[x % chars.length]).join('');
}

function getPasswordStrength(pwd: string): { label: string; score: number } {
  if (!pwd) return { label: 'Empty', score: 0 };
  let score = 0;
  if (pwd.length >= 8) score += 1;
  if (pwd.length >= 14) score += 1;
  if (pwd.length >= 20) score += 1;
  if (/[0-9]/.test(pwd)) score += 1;
  if (/[^a-zA-Z0-9]/.test(pwd)) score += 1;

  if (score <= 1) return { label: 'Weak', score: 1 };
  if (score <= 3) return { label: 'Good', score: 2 };
  if (score <= 4) return { label: 'Strong', score: 3 };
  return { label: 'Very Strong', score: 4 };
}

const SUGGESTED_TAGS = ['dev', 'design', 'inspiration', 'reading', 'tools', 'skill'];

function makeDefaultCodeFile(lang = 'typescript', code = ''): CodeFileDraft {
  const ext = CODE_EXTENSION_BY_LANGUAGE[lang] || 'txt';
  return {
    id: crypto.randomUUID(),
    path: `snippet.${ext}`,
    code,
    language: lang,
  };
}

export const CaptureSheet: React.FC<CaptureSheetProps> = ({
  isOpen,
  onClose,
  onSave,
  existingItems,
  folders,
  onCreateFolder,
  isDark = true,
  initialType = 'note',
  initialFolderId,
  initialContent = '',
  initialTitle = '',
  editingItem = null,
}) => {
  const present = useIsPresent();
  const typeMenuId = useId();
  const tagsMenuId = useId();
  const [type, setType] = useState<ItemType>(editingItem?.type ?? initialType);
  const [title, setTitle] = useState(editingItem?.title ?? initialTitle);
  const [content, setContent] = useState(initialContent);
  const [secondaryNote, setSecondaryNote] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState<string | undefined>(
    editingItem?.folderId ?? initialFolderId,
  );
  const [isPinned, setIsPinned] = useState(editingItem?.isPinned ?? false);
  const [tags, setTags] = useState<string[]>(editingItem?.tags ?? []);
  const [tagInput, setTagInput] = useState('');

  // Multi-image state
  const [images, setImages] = useState<CarouselPhoto[]>([]);
  const [imageUrlInput, setImageUrlInput] = useState('');

  // Multi-file code state
  const [codeLanguage, setCodeLanguage] = useState('typescript');
  const [codeFiles, setCodeFiles] = useState<CodeFileDraft[]>(() => [makeDefaultCodeFile()]);
  const [activeCodeFileId, setActiveCodeFileId] = useState<string>('');

  // Credential state
  const [credentialWebsite, setCredentialWebsite] = useState('');
  const [credentialUsername, setCredentialUsername] = useState('');
  const [credentialPassword, setCredentialPassword] = useState('');
  const [credentialNotes, setCredentialNotes] = useState('');
  const [showCredentialPassword, setShowCredentialPassword] = useState(false);

  // Mobile view toggle (Editor vs Live Card)
  const [mobileTab, setMobileTab] = useState<'editor' | 'preview'>('editor');

  // Note Checklist Mode
  const [isChecklistMode, setIsChecklistMode] = useState(false);
  const [checklistItems, setChecklistItems] = useState<ChecklistItem[]>([]);
  const [newChecklistText, setNewChecklistText] = useState('');

  // Secret Generator
  const [showSecret, setShowSecret] = useState(false);
  const [secretLength, setSecretLength] = useState(20);
  const [secretCategory, setSecretCategory] = useState<
    'password' | 'api_key' | 'token' | 'wifi' | 'seed_phrase' | 'other'
  >('password');

  // Preview data for links & socials
  const [isFetchingPreview, setIsFetchingPreview] = useState(false);
  const [previewData, setPreviewData] = useState<LinkPreviewData | null>(null);
  const [duplicateItem, setDuplicateItem] = useState<SavedItem | null>(null);
  const [autoDetectedBadge, setAutoDetectedBadge] = useState<string | null>(null);
  const fetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewVersion = useRef(0);
  const captureDialogRef = useRef<HTMLDialogElement>(null);
  const capturePanelRef = useRef<HTMLDivElement>(null);
  useCardExpansion(capturePanelRef, undefined, 'data-capture-source', false);
  const [formError, setFormError] = useState('');
  const [markdownTab, setMarkdownTab] = useState<'write' | 'render'>('write');

  const triggerFetchPreview = useCallback(async (urlStr: string, forceFresh = false) => {
    const cleanUrl = urlStr.trim();
    if (!cleanUrl) return;
    if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current);
    fetchTimerRef.current = null;
    const version = ++previewVersion.current;
    setIsFetchingPreview(true);
    try {
      const data = await fetchLinkPreview(cleanUrl, forceFresh);
      if (version === previewVersion.current) setPreviewData(data);
    } catch {
      if (version === previewVersion.current) setFormError('Use a valid http or https link.');
    } finally {
      if (version === previewVersion.current) setIsFetchingPreview(false);
    }
  }, []);

  const handleContentChange = useCallback(
    (val: string) => {
      if (title && title === parseSocialUrl(content).extractedInfo?.title) setTitle('');
      setContent(val);
      previewVersion.current += 1;
      if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current);
      fetchTimerRef.current = null;
      setIsFetchingPreview(false);
      setPreviewData(null);
      setFormError('');

      const otherItems = editingItem
        ? existingItems.filter((item) => item.id !== editingItem.id)
        : existingItems;
      setDuplicateItem(findDuplicateItem(val, otherItems));

      const trimmed = val.trim();
      if (!trimmed || editingItem) return;

      const isWebUrl = (() => {
        try {
          return !/\s/.test(trimmed) && new URL(normalizeUrl(trimmed)).hostname.includes('.');
        } catch {
          return false;
        }
      })();

      if (isWebUrl && isDirectImageUrl(trimmed)) {
        setType('image');
        setAutoDetectedBadge('Image');
        setPreviewData(getImmediateLinkPreview(trimmed));
        void triggerFetchPreview(trimmed);
        return;
      }

      const social = parseSocialUrl(trimmed);
      if (isWebUrl && social.detectedType !== 'link') {
        setType(social.detectedType);
        setAutoDetectedBadge(
          social.detectedType === 'x_post'
            ? 'X Post'
            : social.detectedType === 'reddit_post'
              ? 'Reddit'
              : social.detectedType === 'instagram_post'
                ? 'Instagram'
                : 'Social',
        );
        if (
          social.extractedInfo?.title &&
          (!title || title === parseSocialUrl(content).extractedInfo?.title)
        ) {
          setTitle(social.extractedInfo.title);
        }
        if (!selectedFolderId) {
          const targetKey =
            social.detectedType === 'instagram_post'
              ? 'instagram'
              : social.detectedType === 'x_post'
                ? 'x'
                : social.detectedType === 'reddit_post'
                  ? 'reddit'
                  : '';
          if (targetKey) {
            const match = folders.find((f) => getFolderAppKey(f) === targetKey);
            if (match) setSelectedFolderId(match.id);
          }
        }
        setPreviewData(getImmediateLinkPreview(trimmed));
        setIsFetchingPreview(true);
        fetchTimerRef.current = setTimeout(() => void triggerFetchPreview(trimmed), 200);
        return;
      }

      const isUrl = (() => {
        if (trimmed.includes('\n') || trimmed.includes(' ')) return false;
        try {
          const u =
            trimmed.startsWith('http://') || trimmed.startsWith('https://')
              ? trimmed
              : `https://${trimmed}`;
          const parsed = new URL(u);
          return (
            ['http:', 'https:'].includes(parsed.protocol) &&
            !parsed.username &&
            !parsed.password &&
            parsed.hostname.includes('.') &&
            parsed.hostname.length > 3
          );
        } catch {
          return false;
        }
      })();

      if (isUrl) {
        if (!['link', 'x_post', 'reddit_post', 'instagram_post'].includes(type)) {
          setType('link');
          setAutoDetectedBadge('Smart Web Link');
        }
        setPreviewData(getImmediateLinkPreview(trimmed));
        setIsFetchingPreview(true);
        fetchTimerRef.current = setTimeout(() => void triggerFetchPreview(trimmed), 200);
        return;
      }

      if (
        autoDetectedBadge &&
        ['link', 'x_post', 'reddit_post', 'instagram_post', 'image'].includes(type) &&
        !isWebUrl
      ) {
        setType('note');
        setAutoDetectedBadge(null);
      }

      if (
        type === 'note' &&
        (trimmed.startsWith('# ') || trimmed.includes('```') || trimmed.startsWith('## '))
      ) {
        setType('markdown');
        setAutoDetectedBadge('Markdown Document');
        return;
      }

      if (
        type === 'note' &&
        /^(sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{20,}|ey[a-zA-Z0-9_-]{20,})/.test(trimmed)
      ) {
        setType('secret');
        setSecretCategory('api_key');
        setAutoDetectedBadge('API Key / Token');
        return;
      }

      if (type === 'note' && autoDetectClipboardContent(trimmed).type === 'code') {
        setType('code');
        setAutoDetectedBadge('Code snippet');
      }
    },
    [
      autoDetectedBadge,
      content,
      editingItem,
      existingItems,
      folders,
      selectedFolderId,
      title,
      triggerFetchPreview,
      type,
    ],
  );

  useEffect(() => {
    const dialog = captureDialogRef.current;
    if (isOpen) {
      if (dialog && !dialog.open) {
        dialog.showModal();
        dialog.focus({ preventScroll: true });
      }
      previewVersion.current += 1;
      setIsFetchingPreview(false);
      setFormError('');
      setPreviewData(null);
      setDuplicateItem(null);
      setAutoDetectedBadge(null);
      setMobileTab('editor');
      setMarkdownTab('write');

      if (editingItem) {
        setType(editingItem.type);
        setTitle(editingItem.title || '');
        setSelectedFolderId(editingItem.folderId);
        setIsPinned(editingItem.isPinned);
        setTags(editingItem.tags || []);
        setTagInput('');

        const attached = editingItem.attachments?.map((a) => ({
          url: a.url,
          aspectRatio: a.aspectRatio,
        }));
        if (editingItem.type === 'image') {
          const all: CarouselPhoto[] = [];
          if (editingItem.imageUrl) {
            all.push({ url: editingItem.imageUrl, aspectRatio: editingItem.mediaAspectRatio });
          }
          if (editingItem.additionalImages?.length) {
            all.push(...editingItem.additionalImages);
          }
          setImages(all);
          setContent(editingItem.imageUrl || '');
          setSecondaryNote(editingItem.caption || '');
        } else {
          setImages(attached || []);
        }

        if (editingItem.type === 'note') {
          setContent(editingItem.content || '');
          setIsChecklistMode(Boolean(editingItem.checklist?.length));
          setChecklistItems(editingItem.checklist || []);
          setSecondaryNote('');
        } else if (editingItem.type === 'markdown') {
          setContent(editingItem.content || '');
          setSecondaryNote('');
        } else if (editingItem.type === 'link') {
          setContent(editingItem.url);
          setSecondaryNote(editingItem.description || '');
          setPreviewData({
            title: editingItem.title,
            description: editingItem.description,
            imageUrl: editingItem.previewImage,
            favicon: editingItem.favicon,
            domain: editingItem.domain,
            url: editingItem.url,
          });
        } else if (editingItem.type === 'x_post' || editingItem.type === 'reddit_post') {
          setContent(editingItem.postUrl);
          setSecondaryNote(editingItem.content || '');
        } else if (editingItem.type === 'instagram_post') {
          setContent(editingItem.postUrl || editingItem.imageUrl);
          setSecondaryNote(editingItem.caption || '');
        } else if (editingItem.type === 'secret') {
          setContent(editingItem.secretValue);
          setSecretCategory(editingItem.category);
          setSecondaryNote(editingItem.username || '');
        } else if (editingItem.type === 'credential') {
          const creds = readLocalCredential(editingItem.id);
          setCredentialWebsite(creds?.website || editingItem.title || '');
          setCredentialUsername(creds?.username || '');
          setCredentialPassword(creds?.password || '');
          setCredentialNotes(creds?.notes || '');
          setShowCredentialPassword(false);
        } else if (editingItem.type === 'code') {
          const initialFiles: CodeFileDraft[] = editingItem.files?.length
            ? editingItem.files.map((f) => ({
                id: crypto.randomUUID(),
                path: f.path,
                code: f.code,
                language: languageFromPath(f.path),
              }))
            : [makeDefaultCodeFile(editingItem.language || 'typescript', editingItem.code)];
          setCodeFiles(initialFiles);
          setActiveCodeFileId(initialFiles[0].id);
          setCodeLanguage(initialFiles[0].language);
          setContent(initialFiles[0].code);
          setSecondaryNote(editingItem.description || '');
        }
      } else {
        setType(initialType);
        setTitle(initialTitle || '');
        setContent(initialContent || '');
        setSecondaryNote('');
        setSelectedFolderId(initialFolderId);
        setIsPinned(false);
        setTags([]);
        setTagInput('');
        setImages([]);
        setImageUrlInput('');
        setIsChecklistMode(false);
        setChecklistItems([]);
        setShowSecret(false);
        setCredentialWebsite('');
        setCredentialUsername('');
        setCredentialPassword('');
        setCredentialNotes('');
        setShowCredentialPassword(false);
        const freshCode = makeDefaultCodeFile('typescript', '');
        setCodeFiles([freshCode]);
        setActiveCodeFileId(freshCode.id);
        setCodeLanguage('typescript');

        if (initialContent) {
          handleContentChange(initialContent);
        }
      }

      requestAnimationFrame(() =>
        (
          document.getElementById('capture-url') ||
          document.getElementById('capture-note-content') ||
          document.getElementById('capture-title')
        )?.focus({ preventScroll: true }),
      );
    } else {
      previewVersion.current += 1;
      if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current);
      fetchTimerRef.current = null;
    }
    return () => {
      queueMicrotask(() => {
        if (dialog && !dialog.isConnected) dialog.close();
      });
      previewVersion.current += 1;
      if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current);
    };
  }, [isOpen, editingItem, initialType, initialFolderId, initialContent, initialTitle]);

  const activeCodeFile =
    codeFiles.find((file) => file.id === activeCodeFileId) || codeFiles[0];

  const handleApplyClipboard = async () => {
    const version = previewVersion.current;
    const result = await readClipboardSafely();
    if (version !== previewVersion.current) return;
    if (result.text) {
      sound.pop();
      setFormError('');
      handleContentChange(result.text);
    } else {
      setFormError('Clipboard is empty or unavailable. You can paste directly into the editor.');
    }
  };

  const handleAddTag = (t: string) => {
    const clean = t.trim().replace(/^#/, '').toLowerCase();
    if (!clean || tags.includes(clean)) return;
    sound.click();
    setTags([...tags, clean]);
    setTagInput('');
  };

  const handleRemoveTag = (t: string) => {
    sound.click();
    setTags(tags.filter((x) => x !== t));
  };

  const handleAddChecklistItem = () => {
    if (!newChecklistText.trim()) return;
    sound.pop();
    setChecklistItems([
      ...checklistItems,
      { id: `c-${Date.now()}-${Math.random()}`, text: newChecklistText.trim(), completed: false },
    ]);
    setNewChecklistText('');
  };

  const handleToggleChecklistItem = (id: string) => {
    sound.click();
    setChecklistItems(
      checklistItems.map((item) =>
        item.id === id ? { ...item, completed: !item.completed } : item,
      ),
    );
  };

  const handleDeleteChecklistItem = (id: string) => {
    sound.click();
    setChecklistItems(checklistItems.filter((item) => item.id !== id));
  };

  const applyPreset = (preset: 'skill') => {
    sound.pop();
    if (preset === 'skill') {
      setType('markdown');
      setTitle('Creative System Prompt');
      setContent(
        `# Creative Designer & Architect

> High-craft aesthetic prompt with focus on minimalism, restraint, and tactile feedback.

## Guidelines
- Follow Swiss-style layout principles
- Never use rainbow gradients or unearned emojis
- Ensure zero-friction user workflows`,
      );
      if (!tags.includes('skill')) setTags([...tags, 'skill']);
    }
  };

  const handleGeneratePassword = () => {
    sound.pop();
    const pwd = generateSecurePassword(secretLength, true, true);
    if (type === 'credential') {
      setCredentialPassword(pwd);
    } else {
      setContent(pwd);
    }
  };

  const handleImageFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    sound.pop();

    const readPhoto = (file: File): Promise<CarouselPhoto> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (event) => {
          const url = event.target?.result as string;
          const img = new Image();
          img.onload = () => {
            const aspectRatio =
              img.naturalWidth > 0 && img.naturalHeight > 0
                ? img.naturalWidth / img.naturalHeight
                : undefined;
            resolve({ url, aspectRatio });
          };
          img.onerror = () => resolve({ url });
          img.src = url;
        };
        reader.onerror = () => reject(new Error('Could not read image'));
        reader.readAsDataURL(file);
      });

    try {
      const added = await Promise.all(files.map(readPhoto));
      setImages((prev) => [...prev, ...added]);
      if (!content && type === 'image') {
        setContent(added[0].url);
      }
      if (!title && files.length === 1) {
        setTitle(files[0].name.replace(/\.[^/.]+$/, ''));
      }
    } catch {
      setFormError('Could not load one of the selected images.');
    }
    e.target.value = '';
  };

  const addImageUrl = () => {
    const trimmed = imageUrlInput.trim();
    if (!trimmed) return;
    try {
      const normalized = normalizeUrl(trimmed);
      setImages((prev) => [...prev, { url: normalized }]);
      if (!content && type === 'image') setContent(normalized);
      setImageUrlInput('');
      sound.pop();
    } catch {
      setFormError('Use a valid http or https image URL.');
    }
  };

  const changeCodeText = (val: string) => {
    setContent(val);
    setCodeFiles((prev) =>
      prev.map((f) => (f.id === activeCodeFile?.id ? { ...f, code: val } : f)),
    );
  };

  const selectCodeFile = (file: CodeFileDraft) => {
    setActiveCodeFileId(file.id);
    setContent(file.code);
    setCodeLanguage(file.language);
  };

  const addCodeFile = () => {
    const ext = activeCodeFile?.path.match(/\.([^./\\]+)$/)?.[1] || CODE_EXTENSION_BY_LANGUAGE[codeLanguage] || 'ts';
    let idx = codeFiles.length + 1;
    let path = `file-${idx}.${ext}`;
    while (codeFiles.some((f) => f.path === path)) {
      idx += 1;
      path = `file-${idx}.${ext}`;
    }
    const created: CodeFileDraft = {
      id: crypto.randomUUID(),
      path,
      code: '',
      language: languageFromPath(path),
    };
    setCodeFiles((prev) => [...prev, created]);
    selectCodeFile(created);
  };

  const removeActiveCodeFile = () => {
    if (codeFiles.length < 2 || !activeCodeFile) return;
    const next = codeFiles.filter((f) => f.id !== activeCodeFile.id);
    setCodeFiles(next);
    selectCodeFile(next[0]);
  };

  const renameActiveCodeFile = (path: string) => {
    if (!activeCodeFile) return;
    const lang = languageFromPath(path);
    setCodeFiles((prev) =>
      prev.map((f) => (f.id === activeCodeFile.id ? { ...f, path, language: lang } : f)),
    );
    setCodeLanguage(lang);
  };

  const canSubmit = (() => {
    if (type === 'credential') {
      return Boolean(credentialWebsite.trim() && credentialPassword);
    }
    if (type === 'image') {
      return images.length > 0 || Boolean(content.trim());
    }
    if (type === 'code') {
      return Boolean(content.trim() || codeFiles.some((f) => f.code.trim()));
    }
    return Boolean(content.trim() || title.trim() || checklistItems.length > 0 || images.length > 0);
  })();

  const handleSubmit = useCallback(
    (e?: React.FormEvent | KeyboardEvent) => {
      if (!present) return;
      if (e) e.preventDefault();
      if (!canSubmit) return;

      if (['link', 'x_post', 'reddit_post', 'instagram_post'].includes(type)) {
        try {
          const parsed = new URL(normalizeUrl(content));
          if (!parsed.hostname.includes('.')) throw new Error('Invalid URL');
        } catch {
          setFormError('Add a valid web link before saving.');
          return;
        }
      }

      const id = editingItem?.id || `item-${Date.now()}`;
      const base = {
        id,
        title: title.trim() || 'Untitled',
        createdAt: editingItem?.createdAt || Date.now(),
        isPinned,
        tags,
        folderId: selectedFolderId,
        attachments:
          type !== 'image' && images.length > 0 ? images : undefined,
      };

      let newItem: SavedItem;

      if (type === 'credential') {
        let normalizedSite: string;
        let host: string;
        try {
          normalizedSite = normalizeUrl(credentialWebsite.trim());
          host = new URL(normalizedSite).hostname.replace(/^www\./, '');
        } catch {
          setFormError('Enter a valid website for this credential.');
          return;
        }
        if (!credentialPassword) {
          setFormError('Enter a password for this credential.');
          return;
        }
        const savedCred = saveLocalCredential(id, {
          website: normalizedSite,
          username: credentialUsername.trim(),
          password: credentialPassword,
          notes: credentialNotes.trim(),
        });
        if (!savedCred) {
          setFormError('Browser storage is full. Could not save this credential.');
          return;
        }
        newItem = {
          ...base,
          type: 'credential',
          title: title.trim() || host || 'Credential',
          attachments: undefined,
        };
      } else if (type === 'x_post') {
        const social = parseSocialUrl(content);
        const handleFromUrl = content.match(/(?:twitter\.com|x\.com)\/([a-zA-Z0-9_]+)/)?.[1];
        const authorHandle =
          previewData?.authorHandle ||
          (handleFromUrl
            ? `@${handleFromUrl}`
            : social.extractedInfo?.handle
              ? `@${social.extractedInfo.handle}`
              : '@author');
        const authorName =
          previewData?.author ||
          (title && title !== 'Untitled'
            ? title
            : handleFromUrl || social.extractedInfo?.handle || 'Creator');
        const tweetBody =
          secondaryNote ||
          previewData?.description ||
          (content.startsWith('http') ? 'Post on X' : content);

        newItem = {
          ...base,
          type: 'x_post',
          authorName,
          authorHandle,
          authorAvatar:
            previewData?.authorAvatar || `https://unavatar.io/x/${authorHandle.replace(/^@/, '')}`,
          content: tweetBody,
          postUrl: normalizeUrl(content),
          imageUrl: previewData?.imageUrl,
          likes: previewData?.likes,
          reposts: previewData?.reposts,
        };
      } else if (type === 'reddit_post') {
        const social = parseSocialUrl(content);
        const redditBody =
          secondaryNote ||
          previewData?.description ||
          (content.startsWith('http') ? '' : content);
        newItem = {
          ...base,
          type: 'reddit_post',
          subreddit: social.extractedInfo?.subreddit
            ? social.extractedInfo.subreddit.startsWith('r/')
              ? social.extractedInfo.subreddit
              : `r/${social.extractedInfo.subreddit}`
            : previewData?.publisher || 'r/reddit',
          author: previewData?.author || '',
          title: title || previewData?.title || social.extractedInfo?.title || 'Reddit Post',
          content: redditBody,
          postUrl: normalizeUrl(content),
          imageUrl: previewData?.imageUrl,
        };
      } else if (type === 'instagram_post') {
        const social = parseSocialUrl(content);
        const handleFromUrl = content.match(/instagram\.com\/(?:p|reel|([a-zA-Z0-9_.]+))/)?.[1];
        newItem = {
          ...base,
          type: 'instagram_post',
          handle:
            previewData?.authorHandle ||
            (handleFromUrl
              ? `@${handleFromUrl}`
              : social.extractedInfo?.handle
                ? `@${social.extractedInfo.handle}`
                : '@instagram'),
          caption: secondaryNote || title || previewData?.description || '',
          imageUrl:
            previewData?.imageUrl ||
            (editingItem?.type === 'instagram_post' ? editingItem.imageUrl : ''),
          postUrl: content.startsWith('http') ? normalizeUrl(content) : undefined,
        };
      } else if (type === 'secret') {
        newItem = {
          ...base,
          type: 'secret',
          category: secretCategory,
          title: title || 'Secret Key',
          secretValue: content,
          username: secondaryNote || undefined,
        };
      } else if (type === 'image') {
        const gallery = images.length > 0 ? images : content.trim() ? [{ url: content.trim() }] : [];
        if (!gallery.length) {
          setFormError('Choose an image or paste an image URL.');
          return;
        }
        const [cover, ...rest] = gallery;
        newItem = {
          ...base,
          type: 'image',
          title: title || 'Image',
          imageUrl: cover.url,
          mediaAspectRatio: cover.aspectRatio,
          additionalImages: rest.length ? rest : undefined,
          caption: secondaryNote || undefined,
          attachments: undefined,
        };
      } else if (type === 'code') {
        const files = codeFiles.map((f) => ({
          path: (f.path || 'snippet.txt').trim(),
          code: f.id === activeCodeFile?.id ? content : f.code,
          language: languageFromPath(f.path),
        }));
        if (
          files.some((f) => !f.path) ||
          new Set(files.map((f) => f.path)).size !== files.length
        ) {
          setFormError('Give each code file a unique filename.');
          return;
        }
        const primary = files.find((f) => f.code.trim()) || files[0];
        newItem = {
          ...base,
          type: 'code',
          title: title.trim() || primary.path.split(/[\\/]/).pop() || 'Code Snippet',
          code: primary.code,
          language: primary.language !== 'text' ? primary.language : codeLanguage,
          description: secondaryNote.trim() || undefined,
          files,
        };
      } else if (type === 'markdown') {
        newItem = {
          ...base,
          type: 'markdown',
          title: title || content.split('\n')[0].replace(/^#+\s*/, '') || 'Markdown Document',
          content,
          isSkill:
            content.toLowerCase().includes('skill') ||
            title.toLowerCase().includes('skill') ||
            tags.includes('skill'),
        };
      } else {
        const isUrl = (() => {
          const tr = content.trim();
          if (tr.includes('\n') || tr.includes(' ')) return false;
          try {
            const u = tr.startsWith('http://') || tr.startsWith('https://') ? tr : `https://${tr}`;
            const parsed = new URL(u);
            return parsed.hostname.includes('.') && parsed.hostname.length > 3;
          } catch {
            return false;
          }
        })();

        if ((isUrl || type === 'link') && !isChecklistMode) {
          const fullUrl = normalizeUrl(content);
          let domain = 'link';
          try {
            domain = new URL(fullUrl).hostname.replace(/^www\./, '');
          } catch {
            domain = 'link';
          }
          const immediate = getImmediateLinkPreview(fullUrl);
          newItem = {
            ...base,
            type: 'link',
            title: title || previewData?.title || domain,
            url: fullUrl,
            domain: previewData?.domain || domain,
            description: secondaryNote || previewData?.description || undefined,
            previewImage: previewData ? previewData.imageUrl : immediate.imageUrl,
            favicon:
              previewData?.favicon || `https://www.google.com/s2/favicons?domain=${domain}&sz=64`,
          };
        } else {
          newItem = {
            ...base,
            type: 'note',
            title: title || (isChecklistMode ? 'To-Do List' : 'Note'),
            content,
            checklist: isChecklistMode ? checklistItems : undefined,
            typography: editingItem?.type === 'note' ? editingItem.typography : 'sans',
          };
        }
      }

      if (editingItem?.type === 'credential' && newItem.type !== 'credential') {
        deleteLocalCredential(editingItem.id);
      }

      sound.save();
      onSave(newItem, !editingItem && (isFetchingPreview || fetchTimerRef.current !== null), Boolean(editingItem));
      onClose();
    },
    [
      activeCodeFile?.id,
      canSubmit,
      checklistItems,
      codeFiles,
      codeLanguage,
      content,
      credentialNotes,
      credentialPassword,
      credentialUsername,
      credentialWebsite,
      editingItem,
      images,
      isChecklistMode,
      isFetchingPreview,
      isPinned,
      onClose,
      onSave,
      present,
      previewData,
      secretCategory,
      secondaryNote,
      selectedFolderId,
      tags,
      title,
      type,
    ],
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!present || !isOpen) return;
      if (e.key === 'Escape') onClose();
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        handleSubmit(e);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, present, onClose, handleSubmit]);

  const typeOptions: { id: ItemType; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }[] = [
    { id: 'note', label: 'Note', icon: FileText },
    { id: 'link', label: 'Link', icon: Link2 },
    { id: 'image', label: 'Image', icon: ImageIcon },
    { id: 'code', label: 'Code', icon: Code2 },
    { id: 'markdown', label: 'Markdown', icon: FileCode2 },
    { id: 'secret', label: 'Secret', icon: Lock },
    { id: 'credential', label: 'Login', icon: KeyRound },
    { id: 'x_post', label: 'X', icon: Globe },
    { id: 'reddit_post', label: 'Reddit', icon: MessageSquare },
    { id: 'instagram_post', label: 'IG', icon: ImageIcon },
  ];

  const currentFolder = folders.find((f) => f.id === selectedFolderId);
  const passwordStrength = useMemo(
    () => getPasswordStrength(type === 'credential' ? credentialPassword : content),
    [type, credentialPassword, content],
  );
  const dynamicTagSuggestions = useMemo(() => {
    const contextTags = suggestClipboardTags(content);
    return [...new Set([...contextTags, ...SUGGESTED_TAGS])];
  }, [content]);

  const activeTypeOption = typeOptions.find((o) => o.id === type) || typeOptions[0];
  const ActiveTypeIcon = activeTypeOption.icon;

  return (
    <dialog
      ref={(node) => {
        captureDialogRef.current = node;
        if (node && !node.open) {
          node.showModal();
          node.focus({ preventScroll: true });
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      aria-labelledby="capture-heading"
      className="memory-dialog capture-dialog"
    >
      <div className="capture-backdrop" onClick={onClose} />
      <div
        ref={capturePanelRef}
        inert={!present}
        className={`capture-screen ${type === 'link' || type === 'x_post' ? 'capture-link-screen' : ''}`}
      >
        <div className="capture-editor">
          <div className="capture-header">
            <div className="capture-title-block">
              <h2 id="capture-heading" className="sr-only">
                {editingItem ? 'Edit save' : `New ${activeTypeOption.label}`}
              </h2>
              <button
                type="button"
                popoverTarget={typeMenuId}
                className="capture-type-trigger"
                aria-haspopup="menu"
                aria-label={`Save type: ${activeTypeOption.label}`}
              >
                <ActiveTypeIcon size={14} aria-hidden="true" />
                <span>{activeTypeOption.label}</span>
                <ChevronDown size={13} className="capture-chevron" aria-hidden="true" />
              </button>

              <div
                id={typeMenuId}
                popover="auto"
                role="menu"
                aria-label="Choose save type"
                className="capture-type-popover anchored-dropdown-start"
              >
                {typeOptions.map((option) => {
                  const Icon = option.icon;
                  const active = type === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      popoverTarget={typeMenuId}
                      popoverTargetAction="hide"
                      onClick={() => {
                        sound.click();
                        setType(option.id);
                        setMobileTab('editor');
                      }}
                    >
                      <Icon size={14} aria-hidden="true" />
                      <span>{option.label}</span>
                      {active && <Check size={13} className="ml-auto opacity-75" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>

              {autoDetectedBadge && (
                <span className="capture-detected-type">{autoDetectedBadge}</span>
              )}
            </div>

            <div className="capture-header-actions">
              {!editingItem && (
                <button
                  type="button"
                  className="capture-paste-button"
                  onClick={() => void handleApplyClipboard()}
                  aria-label="Paste from clipboard"
                  title="Paste from clipboard"
                >
                  <Clipboard size={15} />
                </button>
              )}
              {type !== 'link' && type !== 'x_post' && (content.trim() || title.trim() || images.length > 0 || mobileTab === 'preview') && (
                <button
                  type="button"
                  onClick={() => setMobileTab(mobileTab === 'editor' ? 'preview' : 'editor')}
                  aria-label={mobileTab === 'preview' ? 'Edit' : 'Preview'}
                  title={mobileTab === 'preview' ? 'Edit' : 'Preview'}
                  aria-pressed={mobileTab === 'preview'}
                  aria-controls="capture-live-preview"
                  className="capture-preview-toggle"
                >
                  {mobileTab === 'preview' ? <Edit3 size={14} /> : <Eye size={14} />}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  sound.click();
                  onClose();
                }}
                className="capture-close-button"
                aria-label="Close (Esc)"
                title="Close (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="capture-content flex min-h-0">
            <div
              className={`capture-fields flex-1 flex-col min-w-0 ${
                mobileTab === 'preview' && type !== 'link' && type !== 'x_post' ? 'hidden' : 'flex'
              }`}
            >
              <div className="space-y-3.5">
                {duplicateItem && !editingItem && (
                  <div
                    className={`px-3.5 py-2 rounded-2xl text-xs flex items-center gap-2 border ${
                      isDark
                        ? 'bg-amber-950/30 border-amber-800/40 text-amber-200'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 text-amber-500" />
                    <span className="truncate">
                      Already saved: <strong>{duplicateItem.title}</strong>
                    </span>
                  </div>
                )}

                {type !== 'link' && type !== 'note' && type !== 'x_post' && (
                  <input
                    id="capture-title"
                    autoFocus
                    aria-label="Item title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={
                      type === 'markdown'
                        ? 'Document or Skill Name...'
                        : type === 'secret'
                          ? 'Secret Name (e.g. GitHub Token, Wi-Fi)...'
                          : type === 'credential'
                            ? 'Account Name (optional)...'
                            : type === 'code'
                              ? 'Snippet Title...'
                              : type === 'reddit_post'
                                ? 'Reddit Title...'
                                : 'Title (optional)...'
                    }
                    className={`w-full text-xl sm:text-2xl font-bold tracking-tight bg-transparent focus:outline-none placeholder:text-zinc-400 dark:placeholder:text-zinc-600 ${
                      isDark ? 'text-zinc-50' : 'text-zinc-950'
                    }`}
                  />
                )}

                {type === 'link' || type === 'x_post' ? (
                  <div className="capture-link-entry">
                    <label className="capture-link-label" htmlFor="capture-url">
                      {type === 'x_post' ? 'Paste an X post link' : 'Paste a link'}
                    </label>
                    <div className="capture-url-field">
                      <Link2 size={17} aria-hidden="true" />
                      <input
                        id="capture-url"
                        type="url"
                        autoFocus
                        value={content}
                        onChange={(e) => handleContentChange(e.target.value)}
                        placeholder="https://…"
                        autoComplete="off"
                        spellCheck={false}
                      />
                      {content.trim() && (
                        <button
                          type="button"
                          aria-label="Refresh link preview"
                          onClick={() => void triggerFetchPreview(content, true)}
                          disabled={isFetchingPreview}
                        >
                          <RefreshCw
                            size={15}
                            className={isFetchingPreview ? 'animate-spin' : ''}
                          />
                        </button>
                      )}
                    </div>

                    {previewData ? (
                      <div className="capture-link-result">
                        <div className="capture-link-cover">
                          {previewData.imageUrl ? (
                            <img
                              key={previewData.imageUrl}
                              src={previewData.imageUrl}
                              alt="Page cover"
                              onError={() =>
                                setPreviewData((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        imageUrl: undefined,
                                        error: 'The page cover could not load.',
                                      }
                                    : null,
                                )
                              }
                            />
                          ) : (
                            <div className="capture-cover-placeholder">
                              {isFetchingPreview ? (
                                <Loader2 size={24} className="animate-spin" />
                              ) : (
                                <Link2 size={24} />
                              )}
                              <span>
                                {isFetchingPreview ? 'Loading preview' : 'No cover available'}
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="capture-link-copy">
                          <span>{previewData.domain}</span>
                          {type === 'x_post' && (
                            <div className="capture-post-author">
                              {previewData.authorAvatar && (
                                <img src={previewData.authorAvatar} alt="" />
                              )}
                              <span>{previewData.authorHandle}</span>
                            </div>
                          )}
                          <h2>
                            {type === 'x_post'
                              ? previewData.author || title || previewData.title
                              : title || previewData.title}
                          </h2>
                          <p>
                            {previewData.description ||
                              (isFetchingPreview
                                ? 'Getting the page details. You can save right away.'
                                : 'Keep this link in your collection.')}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="capture-link-empty">
                        An article, a useful tool, your next rabbit hole. Keep it here.
                      </p>
                    )}
                    <p className="capture-link-status" role="status">
                      {isFetchingPreview
                        ? 'Getting page details in the background…'
                        : previewData?.error || (previewData ? 'Ready to save' : '')}
                    </p>

                    <details className="capture-link-options" open={Boolean(title || secondaryNote) || undefined}>
                      <summary>
                        Add a title or personal note <span>Optional</span>
                      </summary>
                      <label htmlFor="capture-title">Title</label>
                      <input
                        id="capture-title"
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder={previewData?.title || 'Give it a title'}
                      />
                      <label htmlFor="capture-link-note">Your note</label>
                      <textarea
                        id="capture-link-note"
                        rows={3}
                        value={secondaryNote}
                        onChange={(e) => setSecondaryNote(e.target.value)}
                        placeholder="Why are you keeping this?"
                      />
                      {previewData?.imageUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewData((prev) =>
                              prev ? { ...prev, imageUrl: undefined } : null,
                            )
                          }
                        >
                          Remove cover image
                        </button>
                      )}
                    </details>
                  </div>
                ) : type === 'credential' ? (
                  /* Local Browser-Only Credential Studio */
                  <div className="space-y-3.5">
                    <div
                      className={`px-3.5 py-2.5 rounded-xl text-xs border ${
                        isDark
                          ? 'bg-zinc-900/70 border-zinc-800 text-zinc-300'
                          : 'bg-zinc-50 border-zinc-200 text-zinc-700'
                      }`}
                    >
                      Stored only in this browser. Credentials are never synced to cloud storage.
                    </div>

                    <input
                      type="text"
                      value={credentialWebsite}
                      onChange={(e) => setCredentialWebsite(e.target.value)}
                      placeholder="Website (e.g. github.com)..."
                      className={`w-full px-3.5 py-2.5 rounded-2xl text-xs border bg-transparent focus:outline-none ${
                        isDark ? 'border-zinc-800 text-white' : 'border-zinc-200 text-zinc-900'
                      }`}
                    />

                    <input
                      type="text"
                      value={credentialUsername}
                      onChange={(e) => setCredentialUsername(e.target.value)}
                      placeholder="Username or email (optional)..."
                      className={`w-full px-3.5 py-2.5 rounded-2xl text-xs border bg-transparent focus:outline-none ${
                        isDark ? 'border-zinc-800 text-white' : 'border-zinc-200 text-zinc-900'
                      }`}
                    />

                    <div
                      className={`p-4 rounded-2xl border space-y-3 ${
                        isDark ? 'bg-zinc-900/60 border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider">
                          Password
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleGeneratePassword}
                            className="px-2.5 py-1 rounded-xl text-[11px] border border-[var(--line)] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer flex items-center gap-1"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Generate</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowCredentialPassword((v) => !v)}
                            className="p-1 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                            title={showCredentialPassword ? 'Hide password' : 'Show password'}
                          >
                            {showCredentialPassword ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                      <input
                        type={showCredentialPassword ? 'text' : 'password'}
                        value={credentialPassword}
                        onChange={(e) => setCredentialPassword(e.target.value)}
                        placeholder="Enter or generate password..."
                        className={`w-full text-sm font-mono bg-transparent focus:outline-none ${
                          isDark ? 'text-white' : 'text-zinc-900'
                        }`}
                      />
                    </div>

                    <textarea
                      rows={2}
                      value={credentialNotes}
                      onChange={(e) => setCredentialNotes(e.target.value)}
                      placeholder="Recovery notes (optional)..."
                      className={`w-full px-3.5 py-2.5 rounded-2xl text-xs border bg-transparent focus:outline-none resize-none ${
                        isDark ? 'border-zinc-800 text-white' : 'border-zinc-200 text-zinc-900'
                      }`}
                    />
                  </div>
                ) : type === 'reddit_post' ? (
                  <div className="space-y-3.5">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider">
                          Reddit Thread URL
                        </span>
                        {isFetchingPreview && (
                          <span className="flex items-center gap-1.5 text-xs text-zinc-400 font-mono">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Fetching thread...</span>
                          </span>
                        )}
                      </div>

                      <div className="relative flex items-center">
                        <input
                          type="url"
                          value={content}
                          onChange={(e) => handleContentChange(e.target.value)}
                          placeholder="https://reddit.com/r/subreddit/comments/..."
                          className={`w-full pl-3.5 pr-20 py-2.5 rounded-2xl text-xs font-mono border bg-transparent focus:outline-none placeholder:text-zinc-400 ${
                            isDark
                              ? 'border-zinc-800 text-white bg-zinc-900/40'
                              : 'border-zinc-200 text-zinc-900 bg-zinc-50'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (content.trim()) void triggerFetchPreview(content.trim(), true);
                          }}
                          disabled={!content.trim() || isFetchingPreview}
                          className={`absolute right-1.5 px-3 py-1 rounded-xl text-[11px] font-medium border cursor-pointer flex items-center gap-1 ${
                            isDark
                              ? 'border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                              : 'border-zinc-200 bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                          } disabled:opacity-40 disabled:cursor-not-allowed`}
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${isFetchingPreview ? 'animate-spin' : ''}`}
                          />
                          <span>Fetch</span>
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={6}
                      value={secondaryNote}
                      onChange={(e) => setSecondaryNote(e.target.value)}
                      placeholder="Thread excerpt, discussion takeaways or commentary..."
                      className={`w-full p-4 rounded-2xl text-xs border bg-transparent focus:outline-none resize-none leading-relaxed ${
                        isDark
                          ? 'border-zinc-800 text-zinc-200 bg-zinc-900/30'
                          : 'border-zinc-200 text-zinc-800 bg-zinc-50/50'
                      }`}
                    />
                  </div>
                ) : type === 'instagram_post' ? (
                  <div className="space-y-3.5">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider">
                          Instagram Post URL
                        </span>
                        {isFetchingPreview && (
                          <span className="flex items-center gap-1.5 text-xs text-zinc-400 font-mono">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Fetching post...</span>
                          </span>
                        )}
                      </div>

                      <div className="relative flex items-center">
                        <input
                          type="url"
                          value={content}
                          onChange={(e) => handleContentChange(e.target.value)}
                          placeholder="https://instagram.com/p/..."
                          className={`w-full pl-3.5 pr-20 py-2.5 rounded-2xl text-xs font-mono border bg-transparent focus:outline-none placeholder:text-zinc-400 ${
                            isDark
                              ? 'border-zinc-800 text-white bg-zinc-900/40'
                              : 'border-zinc-200 text-zinc-900 bg-zinc-50'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (content.trim()) void triggerFetchPreview(content.trim(), true);
                          }}
                          disabled={!content.trim() || isFetchingPreview}
                          className={`absolute right-1.5 px-3 py-1 rounded-xl text-[11px] font-medium border cursor-pointer flex items-center gap-1 ${
                            isDark
                              ? 'border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                              : 'border-zinc-200 bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                          } disabled:opacity-40 disabled:cursor-not-allowed`}
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${isFetchingPreview ? 'animate-spin' : ''}`}
                          />
                          <span>Fetch</span>
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={6}
                      value={secondaryNote}
                      onChange={(e) => setSecondaryNote(e.target.value)}
                      placeholder="Visual notes or caption..."
                      className={`w-full p-4 rounded-2xl text-xs border bg-transparent focus:outline-none resize-none leading-relaxed ${
                        isDark
                          ? 'border-zinc-800 text-zinc-200 bg-zinc-900/30'
                          : 'border-zinc-200 text-zinc-800 bg-zinc-50/50'
                      }`}
                    />
                  </div>
                ) : type === 'markdown' ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => applyPreset('skill')}
                        className="px-3 py-1.5 rounded-xl text-xs border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer flex items-center gap-1.5"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-zinc-400" />
                        <span>Load Skill Template</span>
                      </button>

                      <div className="flex items-center p-0.5 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs">
                        <button
                          type="button"
                          onClick={() => setMarkdownTab('write')}
                          className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                            markdownTab === 'write'
                              ? isDark
                                ? 'bg-zinc-800 text-white font-medium'
                                : 'bg-zinc-200 text-zinc-900 font-medium'
                              : 'text-zinc-400'
                          }`}
                        >
                          Write
                        </button>
                        <button
                          type="button"
                          onClick={() => setMarkdownTab('render')}
                          className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                            markdownTab === 'render'
                              ? isDark
                                ? 'bg-zinc-800 text-white font-medium'
                                : 'bg-zinc-200 text-zinc-900 font-medium'
                              : 'text-zinc-400'
                          }`}
                        >
                          Preview
                        </button>
                      </div>
                    </div>

                    {markdownTab === 'write' ? (
                      <textarea
                        rows={9}
                        value={content}
                        onChange={(e) => handleContentChange(e.target.value)}
                        placeholder="Write or paste markdown documents, skills, guidelines (# Heading, - list, ```code)..."
                        className={`w-full p-4 rounded-2xl text-xs font-mono border bg-transparent focus:outline-none resize-none leading-relaxed ${
                          isDark
                            ? 'border-zinc-800 text-zinc-200 bg-zinc-900/40'
                            : 'border-zinc-200 text-zinc-800 bg-zinc-50'
                        }`}
                      />
                    ) : (
                      <div
                        className={`p-4 rounded-2xl border max-h-72 overflow-y-auto ${
                          isDark ? 'border-zinc-800 bg-zinc-900/40' : 'border-zinc-200 bg-zinc-50'
                        }`}
                      >
                        <MarkdownRenderer
                          content={content || '*No markdown content to preview yet*'}
                          isDark={isDark}
                        />
                      </div>
                    )}
                  </div>
                ) : type === 'secret' ? (
                  <div className="space-y-3.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs text-zinc-400 mr-1">Type:</span>
                      {(['password', 'api_key', 'token', 'wifi', 'seed_phrase', 'other'] as const).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            sound.click();
                            setSecretCategory(cat);
                          }}
                          className={`px-2.5 py-1 rounded-xl text-xs capitalize transition-colors cursor-pointer ${
                            secretCategory === cat
                              ? isDark
                                ? 'bg-zinc-800 text-white font-medium'
                                : 'bg-zinc-200 text-zinc-900 font-medium'
                              : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-300'
                          }`}
                        >
                          {cat.replace('_', ' ')}
                        </button>
                      ))}
                    </div>

                    <div
                      className={`p-4 rounded-2xl border space-y-3 ${
                        isDark ? 'bg-zinc-900/60 border-zinc-800' : 'bg-zinc-50 border-zinc-200'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider">
                          Secret Key / Value
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowSecret(!showSecret)}
                          className="p-1 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                          title={showSecret ? 'Hide secret' : 'Show secret'}
                        >
                          {showSecret ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <input
                        type={showSecret ? 'text' : 'password'}
                        value={content}
                        onChange={(e) => setContent(e.target.value)}
                        placeholder="Enter secret, token, or password..."
                        className={`w-full text-sm font-mono bg-transparent focus:outline-none placeholder:text-zinc-400 ${
                          isDark ? 'text-white' : 'text-zinc-900'
                        }`}
                      />

                      <div className="pt-2 border-t border-zinc-200/60 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="text-zinc-400 font-mono text-[11px]">
                            Len: {secretLength}
                          </span>
                          <input
                            type="range"
                            min="8"
                            max="48"
                            value={secretLength}
                            onChange={(e) => {
                              setSecretLength(Number(e.target.value));
                              setContent(generateSecurePassword(Number(e.target.value), true, true));
                            }}
                            className="w-24 accent-zinc-800 dark:accent-zinc-200 cursor-pointer"
                          />
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="text-zinc-400 text-[11px]">Strength:</span>
                          <span
                            className={`font-mono text-[11px] font-medium ${
                              passwordStrength.score >= 3
                                ? 'text-emerald-500'
                                : passwordStrength.score === 2
                                  ? 'text-amber-500'
                                  : 'text-zinc-400'
                            }`}
                          >
                            {passwordStrength.label}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={handleGeneratePassword}
                          className="px-2.5 py-1 rounded-xl text-xs border border-zinc-700 hover:bg-zinc-800 transition-colors cursor-pointer flex items-center gap-1"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Generate</span>
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={secondaryNote}
                      onChange={(e) => setSecondaryNote(e.target.value)}
                      placeholder="Username, account identifier, or notes (optional)..."
                      className={`w-full px-3.5 py-2.5 rounded-2xl text-xs border bg-transparent focus:outline-none placeholder:text-zinc-400 ${
                        isDark ? 'border-zinc-800 text-white' : 'border-zinc-200 text-zinc-900'
                      }`}
                    />
                  </div>
                ) : type === 'code' ? (
                  /* Multi-File Code Studio */
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 overflow-x-auto max-w-full">
                        {codeFiles.map((file) =>
                          file.id === activeCodeFile?.id ? (
                            <input
                              key={file.id}
                              type="text"
                              aria-label={`Filename ${file.path}`}
                              value={file.path}
                              onChange={(e) => renameActiveCodeFile(e.target.value)}
                              className={`w-36 px-2.5 py-1 rounded-lg text-xs font-mono border focus:outline-none ${
                                isDark
                                  ? 'bg-zinc-900 border-zinc-700 text-white'
                                  : 'bg-white border-zinc-300 text-zinc-900'
                              }`}
                            />
                          ) : (
                            <button
                              key={file.id}
                              type="button"
                              onClick={() => selectCodeFile(file)}
                              className="px-2.5 py-1 rounded-lg text-xs font-mono text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                            >
                              {file.path}
                            </button>
                          ),
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {codeFiles.length > 1 && (
                          <button
                            type="button"
                            onClick={removeActiveCodeFile}
                            title="Remove current file"
                            className="p-1.5 rounded-lg text-[var(--muted)] hover:text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={addCodeFile}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>New file</span>
                        </button>
                        <select
                          aria-label="Syntax language"
                          value={codeLanguage}
                          onChange={(e) => setCodeLanguage(e.target.value)}
                          className={`web-select text-xs ${
                            isDark ? 'border-zinc-800 text-zinc-300' : 'border-zinc-200 text-zinc-800'
                          }`}
                        >
                          <option value="typescript">TypeScript</option>
                          <option value="javascript">JavaScript</option>
                          <option value="python">Python</option>
                          <option value="rust">Rust</option>
                          <option value="go">Go</option>
                          <option value="css">CSS / Tailwind</option>
                          <option value="html">HTML</option>
                          <option value="bash">Bash / Shell</option>
                          <option value="json">JSON</option>
                          <option value="sql">SQL</option>
                        </select>
                      </div>
                    </div>

                    <textarea
                      rows={8}
                      value={content}
                      onChange={(e) => changeCodeText(e.target.value)}
                      placeholder="Paste or write code snippet..."
                      className={`w-full p-4 rounded-2xl text-xs font-mono border bg-transparent focus:outline-none resize-none leading-relaxed ${
                        isDark
                          ? 'border-zinc-800 text-zinc-200 bg-zinc-900/40'
                          : 'border-zinc-200 text-zinc-800 bg-zinc-50'
                      }`}
                    />
                  </div>
                ) : type === 'image' ? (
                  /* Multi-Image Studio */
                  <div className="space-y-3">
                    {images.length > 0 && (
                      <ImageCarousel
                        photos={images}
                        compact
                        onRemove={(idx) => {
                          setImages((prev) => prev.filter((_, i) => i !== idx));
                        }}
                      />
                    )}

                    <label
                      className={`p-5 rounded-2xl border border-dashed flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
                        isDark
                          ? 'border-zinc-800 hover:border-zinc-700 bg-zinc-900/30'
                          : 'border-zinc-300 hover:border-zinc-400 bg-zinc-50'
                      }`}
                    >
                      <Upload className="w-5 h-5 text-zinc-400 mb-1.5 stroke-[1.5]" />
                      <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                        {images.length > 0 ? 'Add more images' : 'Choose image files'}
                      </span>
                      <span className="text-[11px] text-zinc-400 mt-0.5">
                        PNG, JPG, WebP, GIF · select one or multiple
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={(e) => void handleImageFiles(e)}
                        className="hidden"
                      />
                    </label>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={imageUrlInput}
                        onChange={(e) => setImageUrlInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addImageUrl();
                          }
                        }}
                        placeholder="Or paste image URL (https://...)..."
                        className={`flex-1 px-3.5 py-2 rounded-xl text-xs border bg-transparent focus:outline-none placeholder:text-zinc-400 ${
                          isDark ? 'border-zinc-800 text-white' : 'border-zinc-200 text-zinc-900'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={addImageUrl}
                        disabled={!imageUrlInput.trim()}
                        className="px-3 py-2 rounded-xl text-xs font-medium border border-[var(--line)] cursor-pointer disabled:opacity-40"
                      >
                        Add URL
                      </button>
                    </div>

                    <input
                      type="text"
                      value={secondaryNote}
                      onChange={(e) => setSecondaryNote(e.target.value)}
                      placeholder="Caption or visual note (optional)..."
                      className={`w-full px-3.5 py-2.5 rounded-2xl text-xs border bg-transparent focus:outline-none placeholder:text-zinc-400 ${
                        isDark ? 'border-zinc-800 text-white' : 'border-zinc-200 text-zinc-900'
                      }`}
                    />
                  </div>
                ) : (
                  /* Note & Checklist Studio */
                  <div className="capture-note-composer">
                    {type === 'note' && (
                      <input
                        id="capture-title"
                        type="text"
                        aria-label="Note title"
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                        placeholder="Title (optional)"
                      />
                    )}

                    {images.length > 0 && (
                      <ImageCarousel
                        photos={images}
                        compact
                        onRemove={(idx) => setImages((prev) => prev.filter((_, i) => i !== idx))}
                      />
                    )}

                    {isChecklistMode ? (
                      <div className="space-y-2">
                        <div className="space-y-1.5 max-h-56 overflow-y-auto no-scrollbar">
                          {checklistItems.map((item) => (
                            <div
                              key={item.id}
                              className={`flex items-center justify-between gap-2.5 p-2.5 rounded-xl border text-xs ${
                                isDark
                                  ? 'bg-zinc-900/60 border-zinc-800'
                                  : 'bg-zinc-50 border-zinc-200'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleToggleChecklistItem(item.id)}
                                className="cursor-pointer text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                              >
                                {item.completed ? (
                                  <CheckSquare className="w-4 h-4 text-emerald-500" />
                                ) : (
                                  <Square className="w-4 h-4" />
                                )}
                              </button>
                              <span
                                className={`flex-1 truncate ${item.completed ? 'line-through text-zinc-400' : ''}`}
                              >
                                {item.text}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDeleteChecklistItem(item.id)}
                                className="text-zinc-400 hover:text-red-500 cursor-pointer p-0.5"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={newChecklistText}
                            onChange={(e) => setNewChecklistText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddChecklistItem();
                              }
                            }}
                            aria-label="New checklist item"
                            placeholder="Add a task…"
                            className={`flex-1 px-3.5 py-2.5 rounded-xl text-xs border bg-transparent focus:outline-none placeholder:text-zinc-400 ${
                              isDark
                                ? 'border-zinc-800 text-white'
                                : 'border-zinc-200 text-zinc-900'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={handleAddChecklistItem}
                            aria-label="Add checklist item"
                            className={`p-2.5 rounded-xl border cursor-pointer ${
                              isDark
                                ? 'border-zinc-800 hover:bg-zinc-800'
                                : 'border-zinc-200 hover:bg-zinc-100'
                            }`}
                          >
                            <Plus className="w-4 h-4 text-zinc-400" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <textarea
                        id="capture-note-content"
                        aria-label="Note content"
                        rows={4}
                        value={content}
                        onChange={(e) => handleContentChange(e.target.value)}
                        placeholder="Write anything, or drop a link…"
                      />
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Live Card Preview */}
            <div
              id="capture-live-preview"
              className={`capture-preview w-full md:w-[320px] p-6 border-t md:border-t-0 md:border-l flex flex-col shrink-0 min-w-0 ${
                isDark ? 'bg-[#0B0B0D] border-white/[0.08]' : 'bg-[#F4F4F6] border-zinc-200/90'
              } ${type === 'link' || type === 'x_post' || mobileTab === 'editor' ? 'hidden' : 'flex'}`}
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <span
                    className={`text-[11px] font-mono font-semibold uppercase tracking-wider ${
                      isDark ? 'text-zinc-400' : 'text-zinc-700'
                    }`}
                  >
                    Preview
                  </span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-mono border ${
                      isDark
                        ? 'bg-[#18181C] text-zinc-300 border-white/[0.08]'
                        : 'bg-white text-zinc-800 border-zinc-300 shadow-2xs font-medium'
                    }`}
                  >
                    On your canvas
                  </span>
                </div>

                <div
                  className={`rounded-3xl p-5 border ${
                    isDark
                      ? 'bg-[#161619] border-white/[0.09] text-[#F4F4F5] shadow-[0_8px_32px_rgba(0,0,0,0.5)]'
                      : 'bg-white border-zinc-200/90 text-zinc-950 shadow-[0_4px_24px_rgba(0,0,0,0.06)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full ${
                          isDark ? 'bg-zinc-800 text-zinc-300' : 'bg-zinc-100 text-zinc-800'
                        }`}
                      >
                        <span className="capitalize">{type.replace('_post', '')}</span>
                      </span>

                      {currentFolder && (
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                            isDark
                              ? 'bg-zinc-850 text-zinc-300 border-zinc-750'
                              : 'bg-zinc-100 text-zinc-700 border-zinc-200'
                          }`}
                        >
                          <FolderAppIcon folder={currentFolder} className="w-3 h-3 shrink-0" />
                          <span>{currentFolder.name}</span>
                        </span>
                      )}

                      {isPinned && (
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full ${
                            isDark ? 'bg-zinc-800 text-zinc-200' : 'bg-zinc-100 text-zinc-700'
                          }`}
                        >
                          <Pin className="w-2.5 h-2.5 fill-current" />
                          <span>Pinned</span>
                        </span>
                      )}
                    </div>

                    <span className="text-[11px] text-zinc-400 shrink-0 font-mono">Just now</span>
                  </div>

                  <h3 className="font-semibold text-sm leading-snug mb-2 line-clamp-2">
                    {title ||
                      previewData?.title ||
                      (type === 'credential'
                        ? credentialWebsite || 'Credential'
                        : type === 'secret'
                          ? 'Secret Key'
                          : type === 'code'
                            ? activeCodeFile?.path || 'Code Snippet'
                            : 'Untitled Item')}
                  </h3>

                  {type === 'credential' ? (
                    <p className="font-mono text-xs text-zinc-400">•••••••• · Browser only</p>
                  ) : type === 'secret' ? (
                    <p className="font-mono text-xs text-zinc-400">
                      {showSecret && content ? content : '••••••••••••••••'}
                    </p>
                  ) : type === 'image' ? (
                    <div className="w-full h-36 rounded-xl overflow-hidden bg-zinc-800 flex items-center justify-center">
                      {images[0]?.url || content ? (
                        <img
                          src={images[0]?.url || content}
                          alt="Preview"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="w-8 h-8 text-zinc-600" />
                      )}
                    </div>
                  ) : type === 'code' ? (
                    <pre className="p-3 rounded-xl font-mono text-[11px] bg-zinc-950 text-zinc-200 line-clamp-4 overflow-hidden">
                      {content || '// Code snippet...'}
                    </pre>
                  ) : (
                    <p className="text-xs text-zinc-600 dark:text-zinc-300 line-clamp-4 whitespace-pre-wrap leading-relaxed">
                      {content || secondaryNote || 'Your save preview will appear here...'}
                    </p>
                  )}

                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-3 pt-2.5 border-t border-zinc-100 dark:border-zinc-800/60">
                      {tags.map((t) => (
                        <span key={t} className="text-[10px] font-mono text-zinc-400">
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <p className="mt-4 text-xs leading-relaxed text-zinc-500">
                Preview
              </p>
            </div>
          </div>

          {formError && (
            <p role="alert" className="capture-error px-6 pb-2 text-xs text-rose-500">
              {formError}
            </p>
          )}

          <div className="capture-footer">
            <div className="capture-dock-tools">
              {type === 'note' && (
                <>
                  <label className="capture-tool-icon" title="Attach images" aria-label="Attach images">
                    <ImageIcon size={16} aria-hidden="true" />
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      aria-label="Attach images"
                      onChange={(event) => void handleImageFiles(event)}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    className="capture-tool-icon"
                    title="Checklist"
                    aria-label="Checklist"
                    aria-pressed={isChecklistMode}
                    onClick={() => {
                      sound.click();
                      setIsChecklistMode(!isChecklistMode);
                    }}
                  >
                    <CheckSquare size={16} aria-hidden="true" />
                  </button>
                </>
              )}

              <FolderDropdown
                folders={folders}
                selectedFolderId={selectedFolderId}
                onSelectFolder={(id) => setSelectedFolderId(id || undefined)}
                onCreateFolder={onCreateFolder}
                isDark={isDark}
                emptyLabel="Folder"
                className="capture-folder-picker capture-dock-folder"
              />

              <button
                type="button"
                className="capture-tool-icon"
                title={isPinned ? 'Unpin' : 'Pin'}
                aria-label={isPinned ? 'Unpin save' : 'Pin save'}
                aria-pressed={isPinned}
                onClick={() => {
                  sound.pin();
                  setIsPinned(!isPinned);
                }}
              >
                <Pin size={15} className={isPinned ? 'fill-current' : undefined} aria-hidden="true" />
              </button>

              <button
                type="button"
                popoverTarget={tagsMenuId}
                className="capture-tool-icon capture-tags-trigger"
                title="Tags"
                aria-label="Tags"
                data-has-tags={tags.length > 0}
              >
                <Hash size={15} aria-hidden="true" />
                {tags.length > 0 && <span className="capture-tag-badge">{tags.length}</span>}
              </button>

              <div
                id={tagsMenuId}
                popover="auto"
                role="dialog"
                aria-label="Manage tags"
                className="capture-tags-popover anchored-dropdown-up"
              >
                <div className="capture-tag-entry">
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(event) => setTagInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ',') {
                        event.preventDefault();
                        handleAddTag(tagInput);
                      }
                    }}
                    placeholder="Add tag…"
                    aria-label="Add tags"
                  />
                  <button
                    type="button"
                    aria-label="Add tag"
                    disabled={!tagInput.trim()}
                    onClick={() => handleAddTag(tagInput)}
                  >
                    <Plus size={14} aria-hidden="true" />
                  </button>
                </div>
                {tags.length > 0 && (
                  <ul className="capture-tag-list" aria-label="Added tags">
                    {tags.map((tag) => (
                      <li key={tag}>
                        <span>#{tag}</span>
                        <button
                          type="button"
                          aria-label={`Remove tag ${tag}`}
                          onClick={() => handleRemoveTag(tag)}
                        >
                          <X size={12} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="capture-tag-list capture-tag-quick">
                  {dynamicTagSuggestions.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleAddTag(tag)}
                      disabled={tags.includes(tag)}
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleSubmit()}
              disabled={!canSubmit}
              className="capture-save-button"
            >
              {editingItem ? 'Update' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};
