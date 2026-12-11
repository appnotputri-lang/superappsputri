import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Project } from '../../../domain/project/Project';
import { db, handleFirestoreError, OperationType } from '../../../lib/firebase';
import { collection, query, where, getDocs, doc, setDoc, deleteDoc, updateDoc } from 'firebase/firestore';
import { Upload, FileText, Image as FileImage, File, Trash2, Download, RefreshCw, X, Loader2, Eye, Replace, ExternalLink, MoreVertical, Share2, Copy, Send, History, ChevronDown, ChevronUp, CheckCircle2 } from 'lucide-react';
import { UserProfile } from '../../../../types';
import { AuthService } from '../../../services/AuthService';
import { getApiUrl } from '../../../lib/api';
import { DocumentVersioningService } from '../../../services/DocumentVersioningService';

interface ProjectDocumentUploadProps {
  project: Project;
  currentUser: UserProfile | null;
}

interface UploadedDocument {
  id: string;
  companyId: string;
  projectId: string;
  type?: 'minutes' | 'deed' | 'sksp' | 'custom';
  title: string;
  fileName: string;
  mimeType: string;
  size: number;
  driveFileId: string;
  driveFolderId: string;
  uploadedBy: string;
  uploadedAt: string;
  savedAt?: string;
  createdAt: string;
  documentSource?: 'generated' | 'manual' | 'drive_sync';
  documentCategory?: 'draft_akta' | 'notulen' | 'surat_pernyataan' | 'scan_akta' | 'scan_notulen' | 'sksp' | 'custom';
  parentDocumentId?: string;
  revisionNumber?: number;
  versionStatus?: 'versi awal' | 'revisi';
  isLatest?: boolean;
  documentType?: 'RUPST' | 'RUPSLB';
}

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: number | string;
  modifiedTime?: string;
  webViewLink?: string;
}

const DOCUMENT_TYPES = [
  { value: 'draft_notulen', label: 'Draft Notulen' },
  { value: 'draft_akta', label: 'Draft Akta' },
  { value: 'draft_peralihan', label: 'Draft Peralihan Saham' },
  { value: 'minutes', label: 'Scan Notulen / Keputusan' },
  { value: 'deed', label: 'Scan Akta' },
  { value: 'sksp', label: 'SK / SP' },
  { value: 'custom', label: 'Kustom' },
];

export function ProjectDocumentUpload({ project, currentUser }: ProjectDocumentUploadProps) {
  const [documents, setDocuments] = useState<UploadedDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [driveOnlyFiles, setDriveOnlyFiles] = useState<DriveFileItem[]>([]);
  const [driveSyncLoading, setDriveSyncLoading] = useState(false);

  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isReplaceModalOpen, setIsReplaceModalOpen] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [registeringDriveFile, setRegisteringDriveFile] = useState<DriveFileItem | null>(null);
  const [registerType, setRegisterType] = useState('minutes');
  const [registerCustomTitle, setRegisterCustomTitle] = useState('');
  const [registering, setRegistering] = useState(false);

  const [selectedType, setSelectedType] = useState('minutes');
  const [customTitle, setCustomTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [documentToReplace, setDocumentToReplace] = useState<UploadedDocument | null>(null);
  const [previewDoc, setPreviewDoc] = useState<UploadedDocument | null>(null);
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [shareDoc, setShareDoc] = useState<UploadedDocument | null>(null);
  const [shareNumber, setShareNumber] = useState('');
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState('');
  const [shareSuccess, setShareSuccess] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [expandedRevisions, setExpandedRevisions] = useState<Record<string, boolean>>({});

  const toggleRevisions = (key: string) => {
    setExpandedRevisions(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  // Group documents into families by parentDocumentId or fallback category/title
  const documentFamilies = useMemo(() => {
    const familiesMap = new Map<string, UploadedDocument[]>();

    documents.forEach(doc => {
      // Group by parentDocumentId if present, else fallback to category+title
      // for generated docs, or doc.id. Judul harus ikut jadi kunci: dokumen
      // hasil generate yang kategorinya sama tapi judulnya beda (mis. 3 surat
      // pernyataan Pendirian PT) adalah dokumen yang berbeda, bukan revisi
      // dari satu dokumen yang sama.
      const familyKey = doc.parentDocumentId || (doc.documentCategory && doc.documentSource === 'generated' ? `cat_${doc.documentCategory}__${doc.title || doc.fileName}` : doc.id);
      if (!familiesMap.has(familyKey)) {
        familiesMap.set(familyKey, []);
      }
      familiesMap.get(familyKey)!.push(doc);
    });

    const families = Array.from(familiesMap.entries()).map(([key, list]) => {
      // Sort: highest revisionNumber first, then newest uploadedAt
      const sorted = [...list].sort((a, b) => {
        const revA = typeof a.revisionNumber === 'number' ? a.revisionNumber : 0;
        const revB = typeof b.revisionNumber === 'number' ? b.revisionNumber : 0;
        if (revB !== revA) return revB - revA;
        return new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime();
      });

      // Active/latest document: prefer isLatest === true, else highest revision
      const activeDoc = sorted.find(d => d.isLatest) || sorted[0];

      return {
        key,
        activeDoc,
        allVersions: sorted,
        hasRevisions: sorted.length > 1
      };
    });

    // Sort families by activeDoc uploadedAt descending
    families.sort((a, b) => new Date(b.activeDoc.uploadedAt).getTime() - new Date(a.activeDoc.uploadedAt).getTime());

    return families;
  }, [documents]);

  const handleShareWhatsApp = async () => {
    if (!shareDoc || shareNumber === ' ') return;
    setSharing(true);
    setShareError('');
    setShareSuccess('');
    try {
      const link = `https://drive.google.com/file/d/${shareDoc.driveFileId}/view`;
      const message = `Berikut adalah link dokumen ${shareDoc.title} — ${project.title}:\n\n${link}`;
      
      const userToken = await AuthService.getToken();
      const headers: any = { 'Content-Type': 'application/json' };
      if (userToken) {
        headers['Authorization'] = `Bearer ${userToken}`;
      }
      
      const response = await fetch(getApiUrl('/api/send-whatsapp'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          target: shareNumber === '' ? '120363295728301990@g.us' : shareNumber.trim(),
          message: message
        })
      });
      
      const resText = await response.text();
      let resData;
      try {
        resData = JSON.parse(resText);
      } catch (e) {
        throw new Error("Respon server tidak valid.");
      }
      
      if (response.ok && resData.success) {
        setShareSuccess('Berhasil mengirim link dokumen ke WhatsApp!');
        setTimeout(() => {
          setShareDoc(null);
          setShareNumber('');
          setShareSuccess('');
        }, 2000);
      } else {
        setShareError(resData.error || 'Server menolak mengirim pesan.');
      }
    } catch (err: any) {
      setShareError(err.message || 'Terjadi kesalahan saat mengirim.');
    } finally {
      setSharing(false);
    }
  };

  const syncFromDrive = async (currentDocs?: UploadedDocument[]) => {
    const projId = project?.projectId || (project as any)?.id;
    if (!projId) return;

    setDriveSyncLoading(true);
    try {
      const token = await AuthService.getToken();
      const headers: Record<string, string> = {};
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const response = await fetch(getApiUrl(`/api/v2/drive/list-project-files/${projId}`), {
        headers
      });
      if (!response.ok) {
        return;
      }
      const data = await response.json();
      const driveFiles: DriveFileItem[] = data.files || [];

      const docsToCompare = currentDocs || documents;
      const existingDriveIds = new Set(docsToCompare.map(d => d.driveFileId).filter(Boolean));

      const unrecorded = driveFiles.filter(f => !existingDriveIds.has(f.id));
      setDriveOnlyFiles(unrecorded);
    } catch (err) {
      console.warn('Failed to sync from Drive:', err);
    } finally {
      setDriveSyncLoading(false);
    }
  };

  const fetchDocuments = async () => {
    setLoading(true);
    let docs: UploadedDocument[] = [];
    try {
      const q = query(
        collection(db, 'project_uploaded_documents'),
        where('projectId', '==', project.projectId)
      );
      let snapshot;
      try {
        snapshot = await getDocs(q);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, 'project_uploaded_documents');
        throw err;
      }
      docs = snapshot.docs.map(doc => doc.data() as UploadedDocument);
      docs.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
      setDocuments(docs);
    } catch (error: any) {
      console.error('Failed to fetch uploaded documents:', error);
    } finally {
      setLoading(false);
    }

    // Trigger syncFromDrive with fresh docs array
    syncFromDrive(docs);
  };

  useEffect(() => {
    fetchDocuments();
  }, [project.projectId]);

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!registeringDriveFile) return;

    if (registerType === 'custom' && !registerCustomTitle.trim()) {
      alert('Nama dokumen wajib diisi untuk jenis kustom.');
      return;
    }

    setRegistering(true);
    try {
      const mapTypeToCategory = (type: string) => {
        switch (type) {
          case 'draft_notulen': return 'notulen';
          case 'draft_akta': return 'draft_akta';
          case 'draft_peralihan': return 'draft_akta';
          case 'minutes': return 'scan_notulen';
          case 'deed': return 'scan_akta';
          case 'sksp': return 'sksp';
          default: return 'custom';
        }
      };

      let title = '';
      if (registerType === 'custom') {
        title = registerCustomTitle.trim();
      } else {
        title = DOCUMENT_TYPES.find(d => d.value === registerType)?.label || registeringDriveFile.name;
      }

      const driveFolderId = project.metadata?.driveFolderId || (project as any).driveFolderId || '';
      const now = new Date().toISOString();
      const docId = registeringDriveFile.id; // CRITICAL: driveFileId as docId

      const newDoc: UploadedDocument = {
        id: docId,
        companyId: project.clientId,
        projectId: project.projectId,
        type: registerType as any,
        title: title,
        fileName: registeringDriveFile.name,
        mimeType: registeringDriveFile.mimeType || 'application/octet-stream',
        size: Number(registeringDriveFile.size) || 0,
        driveFileId: registeringDriveFile.id,
        driveFolderId: driveFolderId,
        uploadedBy: currentUser?.name || 'Unknown',
        uploadedAt: registeringDriveFile.modifiedTime || now,
        createdAt: now,
        documentSource: 'drive_sync',
        documentCategory: mapTypeToCategory(registerType)
      };

      try {
        await setDoc(doc(db, 'project_uploaded_documents', docId), newDoc, { merge: true });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `project_uploaded_documents/${docId}`);
        throw err;
      }

      setIsRegisterModalOpen(false);
      setRegisteringDriveFile(null);
      setRegisterCustomTitle('');

      await fetchDocuments();
      alert('Dokumen berhasil didaftarkan.');
    } catch (err: any) {
      console.error('Failed to register file from Drive:', err);
      alert('Gagal mendaftarkan dokumen: ' + (err.message || 'Terjadi kesalahan'));
    } finally {
      setRegistering(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setSelectedFile(e.target.files[0]);
    }
  };

  const toBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const result = reader.result as string;
        resolve(result.split(',')[1]);
      };
      reader.onerror = error => reject(error);
    });
  };

  const uploadFile = async (file: File, isReplace = false, replaceDoc?: UploadedDocument) => {
    let driveFolderId = project.metadata?.driveFolderId || (project as any).driveFolderId;
    
    if (!driveFolderId) {
      setUploading(true);
      try {
        const token = await AuthService.getToken();
        const response = await fetch(getApiUrl('/api/v2/drive/ensure-project-folder'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            project: project
          })
        });

        if (!response.ok) {
          alert('Google Drive folder belum disiapkan untuk proyek ini. Gagal membuat folder otomatis.');
          setUploading(false);
          return;
        }

        alert('Folder Google Drive sedang disiapkan. Silakan coba upload kembali dalam sekejap.');
        setUploading(false);
        return;
      } catch (err) {
        setUploading(false);
        alert('Gagal menyiapkan folder Google Drive otomatis.');
        return;
      }
    }

    if (selectedType === 'custom' && !customTitle.trim()) {
      alert('Nama dokumen wajib diisi untuk jenis kustom.');
      return;
    }

    const builtInTypes = ['draft_notulen', 'draft_akta', 'draft_peralihan', 'minutes', 'deed', 'sksp'];
    if (!isReplace && builtInTypes.includes(selectedType)) {
      const mapTypeToCategory = (type: string) => {
        switch (type) {
          case 'draft_notulen': return 'notulen';
          case 'draft_akta': return 'draft_akta';
          case 'draft_peralihan': return 'draft_akta';
          case 'minutes': return 'scan_notulen';
          case 'deed': return 'scan_akta';
          case 'sksp': return 'sksp';
          default: return 'custom';
        }
      };
      const cat = mapTypeToCategory(selectedType);
      // Jangan asal ambil dokumen pertama sekategori: satu kategori bisa
      // berisi beberapa dokumen berbeda (mis. Draft Akta + Akta Jual Beli
      // Saham sama-sama draft_akta). Utamakan judul yang sama persis;
      // bila tidak ada dan kandidatnya lebih dari satu, jangan tawarkan
      // ganti — upload sebagai dokumen baru (ganti per dokumen dari daftar).
      const label = DOCUMENT_TYPES.find(d => d.value === selectedType)?.label || '';
      const candidates = documents.filter(d => d.documentCategory === cat || d.type === selectedType);
      const existing =
        candidates.find(d => (d.title || '').trim().toLowerCase() === label.trim().toLowerCase()) ||
        (candidates.length === 1 ? candidates[0] : undefined);
      if (existing) {
        setDocumentToReplace(existing);
        setIsReplaceModalOpen(true);
        return;
      }
    }

    setUploading(true);
    try {
      const isRupsDoc = project.jobType === 'rups_t' || project.jobType === 'sirkuler' ||
                        project.jobType === 'rups_lb' || project.jobType === 'sirkuler_rupslb' ||
                        replaceDoc?.documentType === 'RUPST' || replaceDoc?.documentType === 'RUPSLB';

      const rootParentId = replaceDoc ? (replaceDoc.parentDocumentId || replaceDoc.id) : undefined;
      let nextRevNum = 0;
      if (isReplace && replaceDoc && isRupsDoc) {
        const family = documents.filter(d => (d.parentDocumentId === rootParentId || d.id === rootParentId));
        const storedRevs = family.map(d => {
          if (typeof d.revisionNumber === 'number') return d.revisionNumber;
          const match = d.fileName.match(/\s+Revisi\s+(\d+)\.docx$/i);
          return match ? parseInt(match[1], 10) : 0;
        });
        const maxStoredRev = Math.max(0, ...storedRevs);
        nextRevNum = maxStoredRev + 1;
      } else {
        nextRevNum = replaceDoc?.revisionNumber ?? 0;
      }

      const targetFileName = (isReplace && replaceDoc && isRupsDoc)
        ? DocumentVersioningService.getRevisionFileName(replaceDoc.fileName || file.name, nextRevNum)
        : file.name;

      const token = await AuthService.getToken();
      const base64 = await toBase64(file);
      
      const response = await fetch(getApiUrl('/api/v2/drive/upload-file'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          fileName: targetFileName,
          mimeType: file.type,
          parentFolderId: driveFolderId,
          base64
        })
      });

      if (!response.ok) {
        let errMsg = 'Gagal mengunggah berkas ke Google Drive.';
        try {
          const errData = await response.json();
          errMsg = errData.error || errMsg;
        } catch (e) {
          try {
            const textMsg = await response.text();
            if (textMsg) errMsg = `${errMsg} Detail: ${textMsg.substring(0, 200)}`;
          } catch (_) {}
        }
        throw new Error(errMsg);
      }

      let data;
      try {
        data = await response.json();
      } catch (e) {
        throw new Error('Respons dari Google Drive upload tidak valid (bukan JSON).');
      }

      const driveFileId = data.file?.id;
      if (!driveFileId) {
        throw new Error('Respons dari Google Drive upload tidak menyertakan ID berkas.');
      }
      
      let title = '';
      if (selectedType === 'custom') {
        title = customTitle;
      } else {
        title = DOCUMENT_TYPES.find(d => d.value === selectedType)?.label || file.name;
      }

      const mapTypeToCategory = (type: string) => {
        switch (type) {
          case 'draft_notulen': return 'notulen';
          case 'draft_akta': return 'draft_akta';
          case 'draft_peralihan': return 'draft_akta';
          case 'minutes': return 'scan_notulen';
          case 'deed': return 'scan_akta';
          case 'sksp': return 'sksp';
          default: return 'custom';
        }
      };

      const docId = (isReplace && replaceDoc && isRupsDoc)
        ? crypto.randomUUID()
        : (replaceDoc ? replaceDoc.id : crypto.randomUUID());

      const parentDocId = (isReplace && replaceDoc && isRupsDoc)
        ? rootParentId
        : undefined;

      const now = new Date().toISOString();

      const newDoc: UploadedDocument = {
        id: docId,
        parentDocumentId: parentDocId,
        companyId: project.clientId,
        projectId: project.projectId,
        type: (replaceDoc ? replaceDoc.type : selectedType) as any,
        title: replaceDoc ? replaceDoc.title : title,
        fileName: targetFileName,
        mimeType: file.type,
        size: file.size,
        driveFileId,
        driveFolderId: driveFolderId,
        uploadedBy: currentUser?.name || 'Unknown',
        uploadedAt: now,
        savedAt: now,
        createdAt: (isReplace && replaceDoc && !isRupsDoc) ? replaceDoc.createdAt : now,
        documentSource: replaceDoc?.documentSource || 'manual',
        documentCategory: replaceDoc ? (replaceDoc.documentCategory || mapTypeToCategory(replaceDoc.type || 'custom')) : mapTypeToCategory(selectedType),
        revisionNumber: isRupsDoc ? nextRevNum : undefined,
        versionStatus: isRupsDoc ? (nextRevNum === 0 ? 'versi awal' : 'revisi') : undefined,
        isLatest: isRupsDoc ? true : undefined,
        documentType: isRupsDoc ? (replaceDoc?.documentType || DocumentVersioningService.getDocumentType(project.jobType) || 'RUPST') : undefined
      };

      try {
        await setDoc(doc(db, 'project_uploaded_documents', docId), newDoc);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `project_uploaded_documents/${docId}`);
      }
      
      if (isReplace && replaceDoc) {
        if (!isRupsDoc) {
          // Delete the replaced document's drive file for non-RUPST documents
          try {
            await fetch(getApiUrl(`/api/v2/drive/delete-file/${replaceDoc.driveFileId}`), {
              method: 'DELETE',
              headers: { 'Authorization': `Bearer ${token}` }
            });
          } catch (e) {
            console.warn("Could not delete old file from drive:", e);
          }

          // Clean up duplicate records of THIS document only (same category
          // AND same title). Dulu semua dokumen sekategori ikut dihapus —
          // mengganti Surat Pernyataan Alamat menghapus Setor Saham dan
          // Pemilik Manfaat. Tanpa judul, jangan hapus apa pun.
          if (replaceDoc.title && (replaceDoc.documentCategory || replaceDoc.type)) {
            try {
              const catOrType = replaceDoc.documentCategory || mapTypeToCategory(replaceDoc.type || 'custom');
              const dupQuery = query(
                collection(db, 'project_uploaded_documents'),
                where('projectId', '==', project.projectId),
                where('documentCategory', '==', catOrType)
              );
              const dupSnap = await getDocs(dupQuery);
              for (const dDoc of dupSnap.docs) {
                if (dDoc.id !== replaceDoc.id) {
                  const dData = dDoc.data() as UploadedDocument;
                  if ((dData.title || '') !== replaceDoc.title) continue;
                  if (dData.driveFileId) {
                    try {
                      await fetch(getApiUrl(`/api/v2/drive/delete-file/${dData.driveFileId}`), {
                        method: 'DELETE',
                        headers: { 'Authorization': `Bearer ${token}` }
                      });
                    } catch (e) {
                      console.warn(`Could not delete duplicate file from drive for ${dData.driveFileId}:`, e);
                    }
                  }
                  try {
                    await deleteDoc(dDoc.ref);
                  } catch (e) {
                    console.warn(`Could not delete duplicate document record ${dDoc.id}:`, e);
                  }
                }
              }
            } catch (e) {
              console.warn("Error cleaning up duplicate document records:", e);
            }
          }
        } else {
          // For RUPST/RUPSLB: PRESERVE old Drive file! PRESERVE old Firestore record!
          // Mark all previous versions in this family as isLatest: false
          const familyToUpdate = documents.filter(d => (d.parentDocumentId === rootParentId || d.id === rootParentId));
          for (const prevDoc of familyToUpdate) {
            try {
              await updateDoc(doc(db, 'project_uploaded_documents', prevDoc.id), {
                isLatest: false,
                parentDocumentId: rootParentId,
                revisionNumber: typeof prevDoc.revisionNumber === 'number' ? prevDoc.revisionNumber : 0,
                versionStatus: (prevDoc.revisionNumber && prevDoc.revisionNumber > 0) ? 'revisi' : 'versi awal'
              });
            } catch (e) {
              console.warn("Could not update old record isLatest in Firestore:", e);
            }
          }
        }
      }

      setIsUploadModalOpen(false);
      setIsReplaceModalOpen(false);
      setSelectedFile(null);
      setCustomTitle('');
      setDocumentToReplace(null);
      fetchDocuments();
      alert('Dokumen berhasil diunggah.');

    } catch (error: any) {
      console.error(error);
      alert('Gagal mengunggah dokumen: ' + error.message);
    } finally {
      setUploading(false);
    }
  };

  const handleUploadSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      alert('Silakan pilih file terlebih dahulu.');
      return;
    }
    uploadFile(selectedFile);
  };

  const handleDelete = async (docObj: UploadedDocument) => {
    if (!confirm(`Hapus dokumen ${docObj.title}?`)) return;
    try {
      const token = await AuthService.getToken();
      await fetch(getApiUrl(`/api/v2/drive/delete-file/${docObj.driveFileId}`), {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      try {
        await deleteDoc(doc(db, 'project_uploaded_documents', docObj.id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `project_uploaded_documents/${docObj.id}`);
      }
      fetchDocuments();
    } catch (error: any) {
      console.error(error);
      alert('Gagal menghapus dokumen.');
    }
  };

  const getFileIconBgClass = (mimeType: string) => {
    if (mimeType.includes('pdf')) return 'bg-rose-50 border-rose-100/50 text-rose-500';
    if (mimeType.includes('image')) return 'bg-violet-50 border-violet-100/50 text-violet-500';
    if (mimeType.includes('word') || mimeType.includes('officedocument')) return 'bg-blue-50 border-blue-100/50 text-blue-500';
    return 'bg-slate-50 border-slate-100 text-slate-500';
  };

  const getFileIcon = (mimeType: string) => {
    if (mimeType.includes('pdf')) return <FileText className="w-5 h-5 text-rose-500" />;
    if (mimeType.includes('image')) return <FileImage className="w-5 h-5 text-violet-500" />;
    if (mimeType.includes('word') || mimeType.includes('officedocument')) return <FileText className="w-5 h-5 text-blue-500" />;
    return <File className="w-5 h-5 text-slate-400" />;
  };

  return (
    <div className="bg-white border border-slate-200/60 rounded-2xl overflow-visible shadow-xs mt-6">
      <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between">
        <div>
          <h2 className="font-bold text-slate-800 text-[15px] flex items-center gap-2">
            <Upload className="w-4 h-4 text-blue-600" />
            Upload Dokumen Proyek
          </h2>
          <p className="text-xs text-slate-400 mt-1">Kelola dan telusuri seluruh berkas atau hasil generate proyek ini</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={fetchDocuments}
            disabled={loading || driveSyncLoading}
            className="p-2 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-50 transition-colors"
            title="Refresh List & Sinkron Drive"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${(loading || driveSyncLoading) ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={() => {
              setSelectedType('minutes');
              setCustomTitle('');
              setSelectedFile(null);
              setIsUploadModalOpen(true);
            }}
            className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl shadow-xs transition-all flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Dokumen</span>
          </button>
        </div>
      </div>

      <div className="p-0">
        {/* Unrecorded Drive Files Section */}
        {driveOnlyFiles.length > 0 && (
          <div className="bg-amber-50/70 border-b border-amber-200/80 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-200/80 text-amber-800 border border-amber-300">
                  Belum Tercatat
                </span>
                <h3 className="font-bold text-amber-900 text-[13.5px]">
                  Berkas Ditemukan di Drive ({driveOnlyFiles.length})
                </h3>
              </div>
              {driveSyncLoading && (
                <span className="text-xs text-amber-700 flex items-center gap-1.5 font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" /> Memeriksa Drive...
                </span>
              )}
            </div>
            <p className="text-xs text-amber-800/80">
              Berkas berikut berada di folder Google Drive proyek tetapi belum tercatat di Firestore. Klik <strong>Daftarkan</strong> untuk mencatatnya sebagai dokumen resmi.
            </p>

            <div className="divide-y divide-amber-200/60 bg-white rounded-xl border border-amber-200/80 overflow-hidden shadow-xs">
              {driveOnlyFiles.map((driveFile) => (
                <div key={driveFile.id} className="p-3.5 flex items-center justify-between gap-3 hover:bg-amber-50/40 transition-colors">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${getFileIconBgClass(driveFile.mimeType || '')}`}>
                      {getFileIcon(driveFile.mimeType || '')}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="font-bold text-slate-800 text-[13px] truncate" title={driveFile.name}>
                        {driveFile.name}
                      </h4>
                      <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
                        {driveFile.size && (
                          <span>{(Number(driveFile.size) / 1024 / 1024).toFixed(2)} MB</span>
                        )}
                        {driveFile.modifiedTime && (
                          <>
                            <span>•</span>
                            <span>{new Date(driveFile.modifiedTime).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                          </>
                        )}
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                          Belum Tercatat
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={`https://drive.google.com/file/d/${driveFile.id}/view`}
                      target="_blank"
                      rel="noreferrer"
                      className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
                      title="Buka di Drive"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                    <button
                      onClick={() => {
                        setRegisteringDriveFile(driveFile);
                        setRegisterType('minutes');
                        setRegisterCustomTitle(driveFile.name.replace(/\.[^/.]+$/, ''));
                        setIsRegisterModalOpen(true);
                      }}
                      className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs rounded-lg shadow-xs transition-colors flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Daftarkan</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            <span className="text-xs font-medium text-slate-400">Memuat berkas...</span>
          </div>
        ) : documents.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-[13px] flex flex-col items-center justify-center gap-2">
            <File className="w-10 h-10 text-slate-200" />
            <span>Belum ada dokumen yang diunggah untuk proyek ini.</span>
          </div>
        ) : (
          <div className="divide-y divide-slate-100/70">
            {documentFamilies.map(fam => {
              const docObj = fam.activeDoc;
              const isMenuOpen = activeMenuId === docObj.id;
              const canPreview = docObj.mimeType.includes('pdf') || docObj.mimeType.includes('image');
              const isHistoryOpen = !!expandedRevisions[fam.key];

              return (
                <div key={docObj.id} className="divide-y divide-slate-100/40">
                  <div 
                    className="group relative p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/50 transition-colors"
                  >
                    {/* Left: Icon & File Info */}
                    <div className="flex items-start gap-4 min-w-0 flex-1">
                      <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border transition-all group-hover:scale-102 ${getFileIconBgClass(docObj.mimeType)}`}>
                        {getFileIcon(docObj.mimeType)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <h4 
                            className="font-bold text-slate-800 text-[13.5px] leading-snug tracking-tight hover:text-blue-600 transition-colors cursor-pointer"
                            onClick={() => canPreview ? setPreviewDoc(docObj) : window.open(`https://drive.google.com/file/d/${docObj.driveFileId}/view`, '_blank')}
                          >
                            {docObj.title}
                          </h4>

                          {/* Version Badge */}
                          {typeof docObj.revisionNumber === 'number' && docObj.revisionNumber > 0 ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200 uppercase tracking-wider">
                              Revisi {docObj.revisionNumber} (Terbaru)
                            </span>
                          ) : (docObj.versionStatus === 'versi awal' || docObj.revisionNumber === 0) ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/60 uppercase tracking-wider">
                              Versi Awal
                            </span>
                          ) : null}

                          {docObj.documentSource === 'generated' ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200/50 uppercase tracking-wider">
                              Hasil Generate
                            </span>
                          ) : docObj.documentSource === 'drive_sync' ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/60 uppercase tracking-wider">
                              Sync Drive
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-50 text-slate-500 border border-slate-200/30 uppercase tracking-wider">
                              Upload Manual
                            </span>
                          )}

                          {/* Revision History Toggle */}
                          {fam.hasRevisions && (
                            <button
                              type="button"
                              onClick={() => toggleRevisions(fam.key)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/60 transition-colors cursor-pointer"
                              title="Tampilkan riwayat semua revisi sebelumnya"
                            >
                              <History className="w-3.5 h-3.5 text-indigo-600" />
                              <span>Riwayat Revisi ({fam.allVersions.length} versi)</span>
                              {isHistoryOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 font-mono mt-1 truncate max-w-lg" title={docObj.fileName}>
                          {docObj.fileName}
                        </p>
                        <div className="text-[11px] text-slate-400/90 mt-1.5 flex items-center gap-2 flex-wrap font-medium">
                          <span className="text-slate-500">{(docObj.size / 1024 / 1024).toFixed(2)} MB</span>
                          <span className="text-slate-300">•</span>
                          <span>{new Date(docObj.uploadedAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                          <span className="text-slate-300">•</span>
                          <span className="inline-flex items-center gap-1">
                            Oleh: {docObj.uploadedBy}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Right: Actions */}
                    <div className="flex items-center justify-end gap-1.5 shrink-0">
                      {canPreview && (
                        <button
                          onClick={() => setPreviewDoc(docObj)}
                          className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50/80 rounded-lg transition-all duration-150"
                          title="Preview Versi Terbaru"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setShareDoc(docObj);
                        }}
                        className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50/80 rounded-lg transition-all duration-150"
                        title="Kirim via WhatsApp"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                      <a
                        href={`https://drive.google.com/uc?export=download&id=${docObj.driveFileId}`}
                        target="_blank"
                        rel="noreferrer"
                        className="p-2 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50/80 rounded-lg transition-all duration-150"
                        title="Unduh Dokumen Terbaru"
                      >
                        <Download className="w-4 h-4" />
                      </a>

                      <div className="relative">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveMenuId(isMenuOpen ? null : docObj.id);
                          }}
                          className={`p-2 rounded-lg transition-all duration-150 ${isMenuOpen ? 'bg-slate-100 text-slate-700' : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'}`}
                          title="Menu Aksi"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {isMenuOpen && (
                          <>
                            <div 
                              className="fixed inset-0 z-40 cursor-default" 
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveMenuId(null);
                              }} 
                            />
                            <div className="absolute right-0 mt-2 w-48 rounded-xl bg-white border border-slate-200/80 shadow-lg ring-1 ring-black/5 z-50 py-1.5 divide-y divide-slate-100 origin-top-right animate-in fade-in duration-100">
                              <div className="py-1">
                                {canPreview && (
                                  <button
                                    onClick={() => {
                                      setPreviewDoc(docObj);
                                      setActiveMenuId(null);
                                    }}
                                    className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                                  >
                                    <Eye className="w-4 h-4 text-slate-400" />
                                    <span>Preview</span>
                                  </button>
                                )}
                                <a
                                  href={`https://drive.google.com/file/d/${docObj.driveFileId}/view`}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={() => setActiveMenuId(null)}
                                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                                >
                                  <ExternalLink className="w-4 h-4 text-slate-400" />
                                  <span>Buka di Drive</span>
                                </a>
                                <a
                                  href={`https://drive.google.com/uc?export=download&id=${docObj.driveFileId}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={() => setActiveMenuId(null)}
                                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                                >
                                  <Download className="w-4 h-4 text-slate-400" />
                                  <span>Unduh Berkas</span>
                                </a>
                                <button
                                  onClick={() => {
                                    setShareDoc(docObj);
                                    setActiveMenuId(null);
                                  }}
                                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                                >
                                  <Share2 className="w-4 h-4 text-slate-400" />
                                  <span>Kirim via WhatsApp</span>
                                </button>

                                <button
                                  onClick={() => {
                                    const link = `https://drive.google.com/file/d/${docObj.driveFileId}/view`;
                                    navigator.clipboard.writeText(link);
                                    alert('Link Google Drive disalin ke clipboard!');
                                    setActiveMenuId(null);
                                  }}
                                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                                >
                                  <Copy className="w-4 h-4 text-slate-400" />
                                  <span>Salin Link</span>
                                </button>

                                <button
                                  onClick={() => {
                                    setDocumentToReplace(docObj);
                                    setActiveMenuId(null);
                                    if (fileInputRef.current) {
                                      fileInputRef.current.click();
                                    }
                                  }}
                                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors"
                                >
                                  <RefreshCw className="w-4 h-4 text-slate-400" />
                                  <span>Ganti Berkas</span>
                                </button>
                              </div>
                              <div className="py-1">
                                <button
                                  onClick={() => {
                                    handleDelete(docObj);
                                    setActiveMenuId(null);
                                  }}
                                  className="w-full text-left px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 flex items-center gap-2.5 transition-colors"
                                >
                                  <Trash2 className="w-4 h-4 text-red-500" />
                                  <span>Hapus Dokumen</span>
                                </button>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Collapsible Revision History Sub-list */}
                  {fam.hasRevisions && isHistoryOpen && (
                    <div className="bg-slate-50/70 p-4 pl-6 sm:pl-16 border-t border-slate-100 animate-in fade-in duration-150 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-700 mb-2">
                        <History className="w-4 h-4 text-indigo-600" />
                        <span>Riwayat Lengkap Versi Dokumen ({fam.allVersions.length} Versi Tersimpan):</span>
                      </div>
                      <div className="space-y-2">
                        {fam.allVersions.map((rev) => {
                          const isCurrentActive = rev.id === docObj.id;
                          const revCanPreview = rev.mimeType.includes('pdf') || rev.mimeType.includes('image');
                          return (
                            <div 
                              key={rev.id}
                              className={`flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-lg border text-xs gap-3 ${isCurrentActive ? 'bg-blue-50/60 border-blue-200' : 'bg-white border-slate-200 hover:bg-slate-50'}`}
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <div className="shrink-0 flex items-center gap-1.5">
                                  {typeof rev.revisionNumber === 'number' && rev.revisionNumber > 0 ? (
                                    <span className="px-2 py-0.5 rounded font-bold text-[10px] bg-blue-100 text-blue-800 border border-blue-200">
                                      Revisi {rev.revisionNumber}
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded font-bold text-[10px] bg-slate-100 text-slate-700 border border-slate-200">
                                      Versi Awal
                                    </span>
                                  )}
                                  {isCurrentActive && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-bold text-[9px] bg-emerald-100 text-emerald-800">
                                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                      Aktif
                                    </span>
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="font-semibold text-slate-800 truncate" title={rev.fileName}>
                                    {rev.fileName}
                                  </p>
                                  <div className="text-[10.5px] text-slate-400 mt-0.5 flex items-center gap-2">
                                    <span>{(rev.size / 1024 / 1024).toFixed(2)} MB</span>
                                    <span>•</span>
                                    <span>{new Date(rev.uploadedAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                    <span>•</span>
                                    <span>Oleh: {rev.uploadedBy}</span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                {revCanPreview && (
                                  <button
                                    onClick={() => setPreviewDoc(rev)}
                                    className="px-2.5 py-1 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded font-medium border border-slate-200 text-[11px] transition-colors"
                                  >
                                    Preview
                                  </button>
                                )}
                                <a
                                  href={`https://drive.google.com/file/d/${rev.driveFileId}/view`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="px-2.5 py-1 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded font-medium border border-slate-200 text-[11px] flex items-center gap-1 transition-colors"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>Buka Drive</span>
                                </a>
                                <a
                                  href={`https://drive.google.com/uc?export=download&id=${rev.driveFileId}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-medium text-[11px] flex items-center gap-1 transition-colors shadow-xs"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>Unduh</span>
                                </a>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Register Drive File Modal */}
      {isRegisterModalOpen && registeringDriveFile && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="bg-amber-50 px-6 py-4 border-b border-amber-200 flex items-center justify-between">
              <h3 className="font-bold text-amber-900 text-[15px] flex items-center gap-2">
                <FileText className="w-4 h-4 text-amber-600" />
                Daftarkan Dokumen dari Drive
              </h3>
              <button
                onClick={() => {
                  setIsRegisterModalOpen(false);
                  setRegisteringDriveFile(null);
                }}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleRegisterSubmit} className="p-6 space-y-4">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
                <div className="text-slate-400 font-medium">Nama Berkas di Google Drive:</div>
                <div className="font-bold text-slate-700 truncate" title={registeringDriveFile.name}>
                  {registeringDriveFile.name}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600 uppercase tracking-wide">Jenis Dokumen</label>
                <select
                  value={registerType}
                  onChange={(e) => setRegisterType(e.target.value)}
                  className="w-full px-3 py-2.5 text-[13px] bg-slate-50 border border-slate-200 rounded-lg outline-none focus:border-amber-500"
                >
                  {DOCUMENT_TYPES.map(t => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>

              {registerType === 'custom' && (
                <div className="space-y-1.5 animate-in slide-in-from-top-2 duration-200">
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-wide">Nama Dokumen Kustom</label>
                  <input
                    type="text"
                    required
                    value={registerCustomTitle}
                    onChange={(e) => setRegisterCustomTitle(e.target.value)}
                    placeholder="Masukkan nama dokumen"
                    className="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg outline-none focus:border-amber-500"
                  />
                </div>
              )}

              <div className="pt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsRegisterModalOpen(false);
                    setRegisteringDriveFile(null);
                  }}
                  className="px-4 py-2 text-slate-600 text-[13px] font-medium hover:bg-slate-100 rounded-lg transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={registering}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-[13px] font-medium rounded-lg transition-colors flex items-center gap-2"
                >
                  {registering ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                  {registering ? 'Mendaftarkan...' : 'Daftarkan Dokumen'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-4xl w-full h-[85vh] overflow-hidden flex flex-col animate-in fade-in duration-200">
            <div className="bg-slate-50 px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-800 text-[15px] truncate">{previewDoc.title}</h3>
                <p className="text-[11px] text-slate-500 truncate">{previewDoc.fileName}</p>
              </div>
              <button
                onClick={() => setPreviewDoc(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 bg-slate-100 p-4 flex items-center justify-center overflow-auto">
              {previewDoc.mimeType.includes('pdf') || previewDoc.mimeType.includes('image') ? (
                <iframe
                  src={`https://drive.google.com/file/d/${previewDoc.driveFileId}/preview`}
                  className="w-full h-full border-0 rounded-lg bg-white shadow-sm"
                  title={previewDoc.title}
                  allow="autoplay"
                />
              ) : (
                <div className="text-center p-6 bg-white rounded-xl shadow-sm border border-slate-200 max-w-md animate-in zoom-in-95 duration-200">
                  <FileText className="w-12 h-12 text-slate-400 mx-auto mb-3" />
                  <p className="text-[14px] text-slate-700 font-medium mb-1">Preview Tidak Tersedia</p>
                  <p className="text-xs text-slate-500 mb-4">
                    Dokumen ini tidak mendukung preview langsung. Silakan buka di Google Drive atau unduh file.
                  </p>
                  <div className="flex justify-center gap-2">
                    <a
                      href={`https://drive.google.com/file/d/${previewDoc.driveFileId}/view`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-medium rounded-lg transition-colors inline-flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>Buka Google Drive</span>
                    </a>
                    <a
                      href={`https://drive.google.com/uc?export=download&id=${previewDoc.driveFileId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[13px] font-medium rounded-lg transition-colors inline-flex items-center gap-1.5"
                    >
                      <Download className="w-4 h-4" />
                      <span>Unduh</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Upload Modal */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="bg-slate-50 px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-slate-800 text-[15px]">Upload Dokumen</h3>
              <button
                onClick={() => setIsUploadModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUploadSubmit} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600 uppercase tracking-wide">Jenis Dokumen</label>
                <select
                  value={selectedType}
                  onChange={(e) => setSelectedType(e.target.value)}
                  className="w-full px-3 py-2.5 text-[13px] bg-slate-50 border border-slate-200 rounded-lg outline-none"
                >
                  {DOCUMENT_TYPES.map(t => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>

              {selectedType === 'custom' && (
                <div className="space-y-1.5 animate-in slide-in-from-top-2 duration-200">
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-wide">Nama Dokumen</label>
                  <input
                    type="text"
                    required
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder="Masukkan nama dokumen"
                    className="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg outline-none focus:border-blue-500"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600 uppercase tracking-wide">Pilih File</label>
                <input
                  type="file"
                  required
                  accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                  onChange={handleFileChange}
                  className="w-full text-[13px]"
                />
                <p className="text-[11px] text-slate-500 mt-1">Support: PDF, DOC, DOCX, JPG, JPEG, PNG</p>
              </div>

              <div className="pt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsUploadModalOpen(false)}
                  className="px-4 py-2 text-slate-600 text-[13px] font-medium hover:bg-slate-100 rounded-lg transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-medium rounded-lg transition-colors flex items-center gap-2 animate-pulse-subtle"
                >
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  {uploading ? 'Mengunggah...' : 'Upload'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Hidden file input for Replace */}
      <input
        type="file"
        ref={fileInputRef}
        className="hidden"
        accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0 && documentToReplace) {
            uploadFile(e.target.files[0], true, documentToReplace);
          }
        }}
      />

      {/* WhatsApp Share Modal */}
      {shareDoc && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-800">Bagikan ke WhatsApp</h3>
              <button 
                onClick={() => { setShareDoc(null); setShareNumber(''); setShareError(''); setShareSuccess(''); }}
                className="text-slate-400 hover:text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="p-6 space-y-4">
              {shareError && (
                <div className="p-3 bg-red-50 text-red-700 text-sm rounded-lg border border-red-100">
                  {shareError}
                </div>
              )}
              {shareSuccess && (
                <div className="p-3 bg-green-50 text-green-700 text-sm rounded-lg border border-green-100">
                  {shareSuccess}
                </div>
              )}
              
              <div className="space-y-3">
                <label className="text-sm font-semibold text-slate-700">Pilih Penerima WhatsApp</label>
                
                <div className="space-y-2">
                  <label className="flex items-center gap-3 p-3 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50 transition-colors">
                    <input 
                      type="radio" 
                      name="whatsappTarget" 
                      value="120363295728301990@g.us"
                      checked={shareNumber === '120363295728301990@g.us' || shareNumber === ''}
                      onChange={(e) => setShareNumber(e.target.value)}
                      className="w-4 h-4 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div>
                      <div className="font-medium text-sm text-slate-800">Grup Kantor</div>
                      <div className="text-xs text-slate-500">Gorpu kantor</div>
                    </div>
                  </label>

                  <label className="flex items-center gap-3 p-3 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50 transition-colors">
                    <input 
                      type="radio" 
                      name="whatsappTarget" 
                      value="08111301991"
                      checked={shareNumber === '08111301991'}
                      onChange={(e) => setShareNumber(e.target.value)}
                      className="w-4 h-4 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div>
                      <div className="font-medium text-sm text-slate-800">Nendi</div>
                      <div className="text-xs text-slate-500">08111301991</div>
                    </div>
                  </label>

                  <label className="flex items-center gap-3 p-3 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50 transition-colors">
                    <input 
                      type="radio" 
                      name="whatsappTarget" 
                      value="083128916406"
                      checked={shareNumber === '083128916406'}
                      onChange={(e) => setShareNumber(e.target.value)}
                      className="w-4 h-4 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div>
                      <div className="font-medium text-sm text-slate-800">Azizah</div>
                      <div className="text-xs text-slate-500">083128916406</div>
                    </div>
                  </label>
                  
                  <label className="flex items-start gap-3 p-3 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50 transition-colors">
                    <input 
                      type="radio" 
                      name="whatsappTarget" 
                      value="custom"
                      checked={!['120363295728301990@g.us', '08111301991', '083128916406', ''].includes(shareNumber)}
                      onChange={(e) => setShareNumber(' ')}
                      className="w-4 h-4 text-indigo-600 focus:ring-indigo-500 mt-1"
                    />
                    <div className="w-full">
                      <div className="font-medium text-sm text-slate-800">Nomor Lain</div>
                      {!['120363295728301990@g.us', '08111301991', '083128916406', ''].includes(shareNumber) && (
                        <input
                          type="text"
                          value={shareNumber.trim()}
                          onChange={(e) => setShareNumber(e.target.value)}
                          placeholder="Contoh: 081234567890"
                          className="w-full mt-2 px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                          disabled={sharing}
                          onClick={(e) => e.stopPropagation()}
                        />
                      )}
                    </div>
                  </label>
                </div>

                <p className="text-xs text-slate-500 mt-2">
                  Link Google Drive dari dokumen <strong>{shareDoc.title}</strong> akan dikirimkan melalui Fonnte API.
                </p>
              </div>
            </div>
            
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-3">
              <button
                onClick={() => { setShareDoc(null); setShareNumber(''); setShareError(''); setShareSuccess(''); }}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors"
                disabled={sharing}
              >
                Batal
              </button>
              <button
                onClick={handleShareWhatsApp}
                disabled={sharing || !!shareSuccess || shareNumber === ' '}
                className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {sharing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                Kirim
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Replace Confirmation Modal */}
      {isReplaceModalOpen && documentToReplace && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-sm w-full overflow-hidden p-6 text-center animate-in zoom-in-95 duration-200">
            <div className="w-12 h-12 rounded-full bg-amber-100 flex items-center justify-center text-amber-600 mx-auto mb-4">
              <Replace className="w-6 h-6 animate-pulse" />
            </div>
            <h3 className="font-bold text-slate-800 text-[16px] mb-2">Dokumen Sudah Ada</h3>
            <p className="text-[13px] text-slate-500 mb-6">
              Dokumen <span className="font-semibold text-slate-700">"{documentToReplace.title || documentToReplace.fileName}"</span> sudah ada. Apakah ingin mengganti file yang lama?
            </p>
            <div className="flex justify-center gap-3">
              <button
                onClick={() => {
                  setIsReplaceModalOpen(false);
                  setDocumentToReplace(null);
                  setUploading(false);
                }}
                className="px-4 py-2 text-slate-600 text-[13px] font-medium bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                Batal
              </button>
              <button
                onClick={() => {
                  if (selectedFile) {
                    uploadFile(selectedFile, true, documentToReplace);
                  }
                }}
                disabled={uploading}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-[13px] font-medium rounded-lg transition-colors flex items-center gap-2"
              >
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Ganti'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
