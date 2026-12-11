import { db } from '../lib/firebase';
import { getApiUrl } from '../lib/api';
import { doc, getDoc, setDoc, getDocs, collection, query, where, deleteDoc } from 'firebase/firestore';
import { AuthService } from './AuthService';
import { Project, DocumentReference } from '../domain/project/Project';
import { INITIAL_STATE } from '../domain/company/initialCompanyData';
import { DocumentVersioningService } from './DocumentVersioningService';

export interface UploadedDocument {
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
  createdAt: string;
  documentSource?: 'generated' | 'manual';
  documentCategory?: 'draft_akta' | 'notulen' | 'surat_pernyataan' | 'scan_akta' | 'scan_notulen' | 'sksp' | 'custom';
}

export class DocumentGenerationService {
  /**
   * Generates and uploads all relevant documents for a project, replacing any existing ones in Drive/Firestore.
   */
  static async generateAndUploadAllForProject(
    projectId: string,
    rawData?: any,
    currentUserEmail?: string,
    currentUserName?: string,
    options?: {
      allowedKinds?: ('notulen' | 'pernyataan' | 'akta' | 'pendirian' | 'peralihan_saham')[];
    }
  ): Promise<void> {
    // 1. Fetch project document to verify it exists and has driveFolderId
    const projectRef = doc(db, 'office_projects', projectId);
    const projectSnap = await getDoc(projectRef);
    if (!projectSnap.exists()) {
      throw new Error(`Proyek dengan ID ${projectId} tidak ditemukan.`);
    }

    const project = { ...projectSnap.data(), projectId: projectSnap.id } as Project;
    let driveFolderId = project.metadata?.driveFolderId || (project as any).driveFolderId;
    
    if (!driveFolderId) {
      console.log(`[DocumentGenerationService] Project ${projectId} has no driveFolderId. Attempting to ensure folder...`);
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
        throw new Error('Google Drive folder belum disiapkan untuk proyek ini. Gagal membuat folder otomatis.');
      }

      // Re-fetch project to get newly created driveFolderId
      const updatedSnap = await getDoc(projectRef);
      const updatedProject = updatedSnap.data() as Project;
      driveFolderId = updatedProject.metadata?.driveFolderId || (updatedProject as any).driveFolderId;

      if (!driveFolderId) {
        throw new Error('Google Drive folder belum disiapkan untuk proyek ini. Silakan hubungi admin.');
      }
    }

    const jobType = project.jobType;

    // 2. Fetch or prepare rawData if not passed
    let dataToUse = rawData;
    if (!dataToUse) {
      let collectionName = '';
      if (jobType === 'rups_lb' || jobType === 'sirkuler_rupslb') {
        collectionName = 'projects';
      } else if (jobType === 'rups_t' || jobType === 'sirkuler') {
        collectionName = 'rupst_projects';
      } else if (jobType === 'pendirian_pt' || jobType === 'pendirian_cv' || jobType === 'perubahan_cv') {
        collectionName = 'pendirian_projects';
      }

      if (collectionName) {
        const documentsColRef = collection(db, 'office_projects', projectId, 'documents');
        const docsSnap = await getDocs(documentsColRef);
        let refId = '';
        if (!docsSnap.empty) {
          const docRef = docsSnap.docs[0].data() as DocumentReference;
          refId = docRef.refId || '';
        }

        if (refId) {
          const rawSnap = await getDoc(doc(db, collectionName, refId));
          if (rawSnap.exists()) {
            dataToUse = rawSnap.data();
          }
        }

        if (!dataToUse) {
          const colRef = collection(db, collectionName);
          const cleanTitle = project.title?.includes(' — ') 
            ? project.title.split(' — ')[1].trim() 
            : project.title?.includes(' - ') 
              ? project.title.split(' - ')[1].trim() 
              : project.title || '';

          if (project.clientId) {
            let qClient;
            if (collectionName === 'pendirian_projects') {
              qClient = query(colRef, where('selectedProfileId', '==', project.clientId));
            } else {
              qClient = query(colRef, where('clientId', '==', project.clientId));
            }
            const qSnapClient = await getDocs(qClient);
            if (!qSnapClient.empty) {
              dataToUse = qSnapClient.docs[0].data();
            }
          }

          if (!dataToUse && cleanTitle) {
            let q;
            if (collectionName === 'pendirian_projects') {
              if (jobType === 'pendirian_cv' || jobType === 'perubahan_cv') {
                q = query(colRef, where('namaCV', '==', cleanTitle.replace(/^CV\.?\s*/i, '').trim()));
              } else {
                q = query(colRef, where('namaPt', '==', cleanTitle));
              }
            } else {
              q = query(colRef, where('companyName', '==', cleanTitle));
            }
            const qSnap = await getDocs(q);
            if (!qSnap.empty) {
              dataToUse = qSnap.docs[0].data();
            } else {
              const allSnap = await getDocs(colRef);
              const projectTitleUpper = cleanTitle.toUpperCase();
              const bareTitleUpper = projectTitleUpper.replace(/^(PT|CV)\.?\s*/, '').trim();
              for (const d of allSnap.docs) {
                const item = d.data();
                const docTitle = (item.namaPt || item.namaCV || item.companyName || '').toUpperCase().trim();
                if ((docTitle === projectTitleUpper || docTitle === bareTitleUpper) && projectTitleUpper !== '') {
                  dataToUse = item;
                  break;
                }
              }
            }
          }
        }
      }
    }

    if (!dataToUse) {
      throw new Error('Data form tidak ditemukan untuk proyek ini. Silakan sinkronkan atau isi data terlebih dahulu.');
    }

    // 3. Determine document kinds to generate
    interface DocKindToGenerate {
      kind: 'notulen' | 'pernyataan' | 'akta' | 'pendirian' | 'peralihan_saham';
      category: 'draft_akta' | 'notulen' | 'surat_pernyataan' | 'custom';
      label: string;
      title?: string;
      transferData?: any;
      boData?: any;
    }

    const mergedData = { ...INITIAL_STATE, ...dataToUse } as any;

    let kinds: DocKindToGenerate[] = [];
    if (jobType === 'pendirian_pt') {
      kinds = [
        { kind: 'pendirian', category: 'draft_akta', label: 'Dokumen Pendirian', title: 'Akta Pendirian' },
        { kind: 'pernyataan', category: 'surat_pernyataan', label: 'Surat Pernyataan Setor Saham', title: 'Surat Pernyataan Setor Saham' },
        { kind: 'pernyataan', category: 'surat_pernyataan', label: 'Surat Pernyataan Alamat Perseroan', title: 'Surat Pernyataan Alamat Perseroan' },
      ];
      // Surat Pernyataan Pemilik Manfaat: 1 surat per pemegang saham dengan
      // saham lebih dari 25% dari total saham yang telah ditempatkan.
      const totalSaham = (mergedData.shareholders || []).reduce((s: number, p: any) => s + (p.sharesOwned || 0), 0);
      const bos = (mergedData.shareholders || []).filter(
        (p: any) => totalSaham > 0 && ((p.sharesOwned || 0) / totalSaham) * 100 > 25
      );
      bos.forEach((p: any) => {
        kinds.push({
          kind: 'pernyataan',
          category: 'surat_pernyataan',
          label: `Surat Pernyataan Pemilik Manfaat - ${p.name}`,
          title: `Surat Pernyataan Pemilik Manfaat - ${p.name}`,
          boData: p,
        });
      });
    } else if (jobType === 'pendirian_cv') {
      kinds = [{ kind: 'pendirian', category: 'draft_akta', label: 'Dokumen Pendirian', title: 'Akta Pendirian CV' }];
    } else if (jobType === 'perubahan_cv') {
      kinds = [
        { kind: 'pendirian', category: 'draft_akta', label: 'Dokumen Perubahan', title: 'Akta Perubahan CV' },
        { kind: 'notulen', category: 'notulen', label: 'Notulen Rapat CV', title: 'Notulen Rapat CV' },
      ];
    } else if (jobType === 'rups_t' || jobType === 'sirkuler') {
      kinds = [
        { kind: 'notulen', category: 'notulen', label: 'Draft Notulen / Sirkuler', title: 'Draft Notulen / Sirkuler' },
        { kind: 'pernyataan', category: 'surat_pernyataan', label: 'Surat Pernyataan', title: 'Surat Pernyataan' },
        { kind: 'akta', category: 'draft_akta', label: 'Draft Akta', title: 'Draft Akta' },
      ];
    } else if (jobType === 'rups_lb' || jobType === 'sirkuler_rupslb') {
      kinds = [
        { kind: 'notulen', category: 'notulen', label: 'Draft Notulen / Sirkuler', title: 'Draft Notulen / Sirkuler' },
        { kind: 'akta', category: 'draft_akta', label: 'Draft Akta', title: 'Draft Akta' },
      ];

      // Include Akta Peralihan Saham / Akta Hibah Saham if present
      const transfers = (mergedData.shareTransfersNew && mergedData.shareTransfersNew.length > 0)
        ? mergedData.shareTransfersNew
        : (mergedData.shareTransfers || []);

      if (transfers.length > 0) {
        transfers.forEach((t: any, idx: number) => {
          const rawType = (t.type || t.transferType || '').toString().toLowerCase();
          const isHibah = rawType.includes('hibah');
          const title = isHibah ? `Akta Hibah Saham ${idx + 1}` : `Akta Jual Beli Saham ${idx + 1}`;
          kinds.push({
            kind: 'peralihan_saham',
            category: 'draft_akta',
            label: title,
            title,
            transferData: t
          });
        });
      }
    }

    if (options?.allowedKinds && options.allowedKinds.length > 0) {
      kinds = kinds.filter(item => options.allowedKinds!.includes(item.kind));
    }

    if (kinds.length === 0) {
      if (options?.allowedKinds && options.allowedKinds.length > 0) {
        console.log('[DocumentGenerationService] No kinds matched allowedKinds filter. Skipping generation.');
        return;
      }
      throw new Error(`Jenis pekerjaan '${jobType}' tidak mendukung generate dokumen otomatis.`);
    }

    // 4. Generate & upload each kind sequentially.
    // Kegagalan satu dokumen TIDAK menghentikan dokumen lain: kegagalan
    // dikumpulkan lalu dilempar di akhir supaya pemanggil bisa memberi tahu
    // user dokumen mana yang masih versi lama di Drive. Dulu error pertama
    // langsung menghentikan loop, lalu ditelan pemanggil sehingga UI tetap
    // menampilkan "berhasil" padahal file di Drive basi.
    const token = await AuthService.getToken();
    const nameToUse = currentUserName || currentUserEmail || 'Sistem';
    const failures: string[] = [];

    for (const item of kinds) {
     try {
      let genResult: { filename: string; blob: Blob } | null = null;

      if (item.kind === 'pendirian') {
        if (jobType === 'perubahan_cv') {
          const { generatePerubahanCVDocx } = await import('../lib/generatePerubahanCVDocx');
          genResult = await generatePerubahanCVDocx(dataToUse, true) as any;
        } else if (jobType === 'pendirian_cv') {
          const { generatePendirianCVDocx } = await import('../lib/generatePendirianCVDocx');
          genResult = await generatePendirianCVDocx(dataToUse, true) as any;
        } else {
          const { generatePendirianDocx } = await import('../lib/generatePendirianDocx');
          genResult = await generatePendirianDocx(dataToUse, true);
        }
      } else if (item.kind === 'peralihan_saham') {
        const { getTransferData, getCompanyBaseData } = await import('../DraftAktaApp');
        const { generateDocxBlob } = await import('../lib/generateDocxJualBeli');
        const { initialData } = await import('../constants');

        const baseCompanyData = getCompanyBaseData(mergedData, initialData);
        const transferDocData = getTransferData(item.transferData, mergedData, baseCompanyData);
        const blob = await generateDocxBlob(transferDocData);

        const isHibah = transferDocData.tipeAkta === 'Hibah';
        const fromName = transferDocData.pihak1Nama || 'Pemilik Saham';
        const toName = transferDocData.pihak2Nama || 'Penerima Saham';
        const company = mergedData.companyName || 'PT';

        const filename = isHibah
          ? `Akta Hibah Saham - ${fromName} ke ${toName} (${company}).docx`
          : `Akta Jual Beli Saham - ${fromName} ke ${toName} (${company}).docx`;

        genResult = { filename, blob };
      } else {
        if (jobType === 'perubahan_cv' && item.kind === 'notulen') {
          const { generateNotulenPerubahanCVDocx } = await import('../lib/generateNotulenPerubahanCVDocx');
          genResult = await generateNotulenPerubahanCVDocx(dataToUse, true) as any;
        } else if (jobType === 'pendirian_pt' && item.kind === 'pernyataan') {
          if (item.title === 'Surat Pernyataan Setor Saham') {
            const { generatePernyataanSetorSahamDocx } = await import('../lib/generatePernyataanSetorSahamDocx');
            genResult = await generatePernyataanSetorSahamDocx(dataToUse, true) as any;
          } else if (item.title === 'Surat Pernyataan Alamat Perseroan') {
            const { generatePernyataanAlamatDocx } = await import('../lib/generatePernyataanAlamatDocx');
            genResult = await generatePernyataanAlamatDocx(dataToUse, true) as any;
          } else if (item.title?.startsWith('Surat Pernyataan Pemilik Manfaat')) {
            const { generatePernyataanPemilikManfaatDocx } = await import('../lib/generatePernyataanPemilikManfaatDocx');
            genResult = await generatePernyataanPemilikManfaatDocx(dataToUse, item.boData, true) as any;
          }
        } else if (jobType === 'rups_t' || jobType === 'sirkuler') {
          if (item.kind === 'notulen') {
            if (mergedData.rupstType === 'sirkuler') {
              const { generateSirkulerLaporanDocx } = await import('../lib/generateSirkulerLaporanDocx');
              genResult = await generateSirkulerLaporanDocx(mergedData, true);
            } else {
              const { generateRUPSTDocx } = await import('../lib/generateRUPSTDocx');
              genResult = await generateRUPSTDocx(mergedData, true);
            }
          } else if (item.kind === 'pernyataan') {
            const { generateRUPSTPernyataanDocx } = await import('../lib/generateRUPSTPernyataanDocx');
            genResult = await generateRUPSTPernyataanDocx(mergedData, true);
          } else if (item.kind === 'akta') {
            const { generateRUPSTAktaDocx } = await import('../lib/generateRUPSTAktaDocx');
            genResult = await generateRUPSTAktaDocx(mergedData, true);
          }
        } else {
          // RUPS LB / sirkuler_rupslb
          if (item.kind === 'notulen') {
            const { generateWordDoc } = await import('../../utils/docxGenerator');
            genResult = await generateWordDoc(mergedData, true);
          } else if (item.kind === 'akta') {
            const { generateRUPSDocx } = await import('../lib/generateRUPSDocx');
            genResult = await generateRUPSDocx(mergedData, true);
          }
        }
      }

      if (!genResult) {
        throw new Error(`Gagal men-generate dokumen ${item.label}.`);
      }

      const { filename, blob } = genResult;

      const isRups = jobType === 'rups_t' || jobType === 'sirkuler' || jobType === 'rups_lb' || jobType === 'sirkuler_rupslb';

      if (isRups) {
        // Apply non-destructive revision versioning system for RUPST & RUPSLB
        await DocumentVersioningService.saveDocumentWithVersioning({
          projectId,
          companyId: project.clientId || '',
          driveFolderId,
          category: item.category,
          title: item.title || (item.category === 'draft_akta' ? (jobType === 'rups_t' || jobType === 'sirkuler' ? 'Draft Akta RUPST' : 'Draft Akta RUPS LB') : (item.category === 'notulen' ? (jobType === 'rups_t' || jobType === 'sirkuler' ? 'Notulen / Sirkuler RUPST' : 'Draft Notulen / Sirkuler') : 'Surat Pernyataan')),
          baseFileName: filename,
          blob,
          jobType,
          userName: nameToUse,
          token
        });
      } else {
        // Fallback for non-RUPST/RUPSLB documents (e.g. pendirian_pt): existing workflow preserved
        const docQuery = query(
          collection(db, 'project_uploaded_documents'),
          where('projectId', '==', projectId)
        );
        const docSnap = await getDocs(docQuery);
        const allDocsForProject = !docSnap.empty ? docSnap.docs.map(d => ({ ref: d.ref, data: d.data() as UploadedDocument })) : [];
        
        const existingDocList = allDocsForProject.filter(d => {
          if (item.title && d.data.title) {
            return d.data.title === item.title;
          }
          return d.data.documentCategory === item.category;
        });
        const existingDoc = existingDocList.length > 0 ? existingDocList[0].data : null;

        const toBase64 = (b: Blob): Promise<string> => {
          return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.readAsDataURL(b);
            reader.onload = () => {
              const result = reader.result as string;
              resolve(result.split(',')[1]);
            };
            reader.onerror = error => reject(error);
          });
        };

        const base64 = await toBase64(blob);

        let response;
        if (existingDoc) {
          response = await fetch(getApiUrl('/api/v2/drive/upload-file'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
              fileName: filename,
              mimeType: blob.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              parentFolderId: driveFolderId,
              base64
            })
          });

          if (!response.ok) {
            let errMsg = `Gagal mengunggah file hasil generate ${item.label} baru ke Google Drive. Status: ${response.status}`;
            try {
              const errData = await response.json();
              errMsg = errData.error || errMsg;
            } catch (e) {
              try {
                const textMsg = await response.text();
                if (textMsg) errMsg = `${errMsg}. Detail: ${textMsg.substring(0, 200)}`;
              } catch (_) {}
            }
            throw new Error(errMsg);
          }

          let driveData;
          try {
            driveData = await response.json();
          } catch (e) {
            throw new Error(`Respons dari Google Drive upload tidak valid (bukan JSON).`);
          }
          const newDriveFileId = driveData.file.id;

          for (let i = 0; i < existingDocList.length; i++) {
            const docItem = existingDocList[i];
            if (docItem.data.driveFileId) {
              try {
                await fetch(getApiUrl(`/api/v2/drive/delete-file/${docItem.data.driveFileId}`), {
                  method: 'DELETE',
                  headers: { 'Authorization': `Bearer ${token}` }
                });
              } catch (e) {
                console.warn(`Could not delete old file from drive for ${docItem.data.driveFileId}:`, e);
              }
            }
            if (i > 0) {
              try {
                await deleteDoc(docItem.ref);
              } catch (e) {
                console.warn(`Could not delete duplicate document record ${docItem.data.id}:`, e);
              }
            }
          }

          const updatedDoc: UploadedDocument = {
            ...existingDoc,
            fileName: filename,
            mimeType: blob.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            size: blob.size,
            driveFileId: newDriveFileId,
            uploadedBy: nameToUse,
            uploadedAt: new Date().toISOString()
          };

          await setDoc(doc(db, 'project_uploaded_documents', existingDoc.id), updatedDoc);
        } else {
          response = await fetch(getApiUrl('/api/v2/drive/upload-file'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
              fileName: filename,
              mimeType: blob.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              parentFolderId: driveFolderId,
              base64
            })
          });

          if (!response.ok) {
            let errMsg = `Gagal mengunggah file hasil generate ${item.label} ke Google Drive. Status: ${response.status}`;
            try {
              const errData = await response.json();
              errMsg = errData.error || errMsg;
            } catch (e) {
              try {
                const textMsg = await response.text();
                if (textMsg) errMsg = `${errMsg}. Detail: ${textMsg.substring(0, 200)}`;
              } catch (_) {}
            }
            throw new Error(errMsg);
          }

          let driveData;
          try {
            driveData = await response.json();
          } catch (e) {
            throw new Error(`Respons dari Google Drive upload tidak valid (bukan JSON).`);
          }
          const driveFileId = driveData.file.id;

          const docId = crypto.randomUUID();
          const nowStr = new Date().toISOString();

          const newDoc: UploadedDocument = {
            id: docId,
            companyId: project.clientId || '',
            projectId: projectId,
            title: item.title || (item.category === 'draft_akta' ? (jobType === 'pendirian_pt' ? 'Akta Pendirian' : jobType === 'pendirian_cv' ? 'Akta Pendirian CV' : 'Draft Akta') : (item.category === 'notulen' ? 'Draft Notulen / Sirkuler' : 'Surat Pernyataan')),
            fileName: filename,
            mimeType: blob.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            size: blob.size,
            driveFileId,
            driveFolderId,
            uploadedBy: nameToUse,
            uploadedAt: nowStr,
            createdAt: nowStr,
            documentSource: 'generated',
            documentCategory: item.category
          };

          await setDoc(doc(db, 'project_uploaded_documents', docId), newDoc);
        }
      }
     } catch (itemErr: any) {
      failures.push(`${item.label}: ${itemErr?.message || itemErr}`);
     }
    }

    if (failures.length > 0) {
      throw new Error(
        `Dokumen berikut gagal diperbarui ke Google Drive:\n• ${failures.join('\n• ')}`
      );
    }
  }
}
