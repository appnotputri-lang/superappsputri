import { db } from '../lib/firebase';
import { getApiUrl, getAuthHeaders } from '../lib/api';
import { 
  collection, 
  doc, 
  getDoc,
  getDocs, 
  getDocsFromCache,
  documentId,
  setDoc, 
  updateDoc, 
  deleteDoc, 
  onSnapshot,
  query,
  where,
  limit,
  orderBy,
  startAfter,
  QueryConstraint,
  writeBatch,
  getCountFromServer,
  runTransaction
} from 'firebase/firestore';
import { handleFirestoreError, OperationType } from '../lib/firebase';
import { CompanyProfile } from '../../types';
import { sanitizeForFirestore, normalizeCompanyName, getUniqueClientKey } from '../utils/sanitize';
import { FirestoreTracker } from '../lib/firestoreTracker';
import { formatCompanyName as formatCompanyNameHelper } from '../lib/formatter';
import { PersonService, normalizeNik, isValidNik } from './PersonService';

export interface ClientDirectoryEntry {
  id: string;
  clientId: string;
  companyName: string;
  searchName: string;
  searchTokens?: string[];
  clientType: string;
  companyType?: string;
  domicile?: string;
  establishmentDeedNumber?: string;
  establishmentDeedDate?: string;
  establishmentNotary?: string;
  establishmentSkNumber?: string;
  establishmentSkDate?: string;
  establishmentYear?: string;
  updatedAt?: string;
  isArchived?: boolean;
  npwp?: string;
  kbliItems?: { code: string; name?: string }[];
  syncStatus?: 'SYNCED' | 'SYNC_FAILED';
}

export interface ClientDirectoryPageOptions {
  clientType?: string;
  showArchived?: boolean;
  searchQuery?: string;
  establishmentYear?: string;
  sortField?: string;
  sortOrder?: 'asc' | 'desc';
  pageSize?: number;
  lastDoc?: any;
  page?: number;
}

export interface ClientDirectoryPageResult {
  items: ClientDirectoryEntry[];
  lastDoc: any;
  hasMore: boolean;
  fromCache: boolean;
}

export class CompanyService {
  /**
   * Migrate legacy cv_profiles to unified profiles collection
   */
  static async migrateLegacyCvProfiles(): Promise<void> {
    try {
      // 1. Migrate CV profiles from legacy 'cv_profiles' collection
      const cvSnap = await getDocs(collection(db, 'cv_profiles'));
      for (const docSnap of cvSnap.docs) {
        const data = docSnap.data();
        const id = docSnap.id;
        
        console.log(`Migrating CV profile ${id} (${data.companyName}) to unified profiles...`);
        
        // Save to 'profiles' collection with clientType: 'CV' and companyType: 'CV'
        await setDoc(doc(db, 'profiles', id), {
          ...data,
          clientType: 'CV',
          companyType: 'CV'
        }, { merge: true });
        
        // Delete from legacy 'cv_profiles' collection
        await deleteDoc(doc(db, 'cv_profiles', id));
      }

      // Load all profiles to perform checks and fixes
      const profilesSnap = await getDocs(collection(db, 'profiles'));
      
      // 2. Add clientType: 'PT' to any existing profiles that don't have it and are NOT CVs
      for (const docSnap of profilesSnap.docs) {
        const data = docSnap.data();
        if (!data.clientType) {
          const isCv = data.companyType === 'CV';
          const defaultClientType = isCv ? 'CV' : 'PT';
          console.log(`Setting default clientType: ${defaultClientType} for profile ${docSnap.id} (${data.companyName})`);
          await updateDoc(doc(db, 'profiles', docSnap.id), {
            clientType: defaultClientType
          });
        }
      }

      // 3. Auto-fix any mismatched CV fields: clientType CV and companyType CV must always match
      for (const docSnap of profilesSnap.docs) {
        const data = docSnap.data();
        const isCvByClientType = data.clientType === 'CV';
        const isCvByCompanyType = data.companyType === 'CV';
        
        if (isCvByClientType && data.companyType !== 'CV') {
          console.log(`Auto-fixing mismatched companyType -> CV for profile ${docSnap.id} (${data.companyName})`);
          await updateDoc(doc(db, 'profiles', docSnap.id), {
            companyType: 'CV'
          });
        } else if (isCvByCompanyType && data.clientType !== 'CV') {
          console.log(`Auto-fixing mismatched clientType -> CV for profile ${docSnap.id} (${data.companyName})`);
          await updateDoc(doc(db, 'profiles', docSnap.id), {
            clientType: 'CV'
          });
        }
      }
    } catch (error) {
      console.warn("[CompanyService] Error migrating cv_profiles:", error);
    }
  }

  private static profilesCache: CompanyProfile[] | null = null;
  private static directoryCache: ClientDirectoryEntry[] | null = null;
  private static pageCache = new Map<string, ClientDirectoryPageResult>();
  private static profileDocsCache = new Map<string, CompanyProfile>();
  private static activeClientsCountCache: number | null = null;

  /**
   * Resets in-memory profiles, directory, and page cache on mutation.
   */
  static clearCache(): void {
    CompanyService.profilesCache = null;
    CompanyService.directoryCache = null;
    CompanyService.pageCache.clear();
    CompanyService.profileDocsCache.clear();
    CompanyService.activeClientsCountCache = null;
  }

  /**
   * Seperti clearCache, tapi directoryCache dipertahankan. Entri yang baru
   * disinkronkan diperbarui di tempat (upsertDirectoryCacheEntry) supaya
   * tidak perlu menarik ulang seluruh direktori klien dari D1 tiap simpan.
   */
  private static clearCacheKeepDirectory(): void {
    CompanyService.profilesCache = null;
    CompanyService.pageCache.clear();
    CompanyService.profileDocsCache.clear();
    CompanyService.activeClientsCountCache = null;
  }

  private static upsertDirectoryCacheEntry(entry: ClientDirectoryEntry): void {
    CompanyService.pageCache.clear();
    CompanyService.activeClientsCountCache = null;
    if (!CompanyService.directoryCache) return;
    const idx = CompanyService.directoryCache.findIndex(e => e.id === entry.id);
    if (idx >= 0) {
      CompanyService.directoryCache[idx] = entry;
    } else {
      CompanyService.directoryCache.push(entry);
    }
  }

  /**
   * Generates search tokens for word-level substring matching in Firestore.
   */
  static generateSearchTokens(name: string): string[] {
    if (!name) return [];
    // Lowercase, remove punctuation and split by whitespace
    const cleanName = name.toLowerCase().replace(/[.,\-/\(\)]/g, ' ');
    const words = cleanName.split(/\s+/).filter(Boolean);
    const tokens = new Set<string>();

    for (const word of words) {
      // Add exact word
      tokens.add(word);
      // Add word prefixes for partial typing support
      for (let i = 1; i <= word.length; i++) {
        tokens.add(word.substring(0, i));
      }
    }
    return Array.from(tokens).filter(Boolean);
  }

  /**
   * Retrieves active clients count using Cloudflare D1 client_directory API.
   */
  static async getActiveClientsCount(): Promise<number> {
    if (CompanyService.activeClientsCountCache !== null) {
      if (process.env.NODE_ENV !== 'production') {
        console.log('[Dashboard]');
        console.log(`activeClients: ${CompanyService.activeClientsCountCache}`);
        console.log('source: D1 client_directory');
        console.log('query: isArchived == false');
        console.log('aggregation: count');
        console.log('cache HIT: YES');
        console.log('network: NO');
        console.log('writes: 0');
      }
      return CompanyService.activeClientsCountCache;
    }

    try {
      const urlStr = getApiUrl('/api/clients') + '?archived=false&limit=1&includeCount=true';
      const res = await fetch(urlStr);
      if (!res.ok) {
        throw new Error(`D1 getActiveClientsCount returned HTTP ${res.status}`);
      }
      const json = await res.json();
      const count = json.total || 0;
      CompanyService.activeClientsCountCache = count;

      if (process.env.NODE_ENV !== 'production') {
        console.log('[Dashboard]');
        console.log(`activeClients: ${count}`);
        console.log('source: D1 client_directory');
        console.log('query: isArchived == false');
        console.log('aggregation: count');
        console.log('cache HIT: NO');
        console.log('network: YES');
        console.log('writes: 0');
      }
      return count;
    } catch (error) {
      console.error('[CompanyService] Error counting active clients from D1:', error);
      if (CompanyService.activeClientsCountCache !== null) {
        return CompanyService.activeClientsCountCache;
      }
      throw error;
    }
  }

  /**
   * Sync single lightweight directory document to client_directory/{clientId} and D1 Database
   */
  static async syncClientDirectoryEntry(clientId: string, data?: Partial<CompanyProfile>): Promise<void> {
    try {
      // Fetch complete, master profile document to build the directory entry
      const docRef = doc(db, 'profiles', clientId);
      const snap = await getDoc(docRef);
      if (!snap.exists()) return;

      const p = { id: snap.id, ...snap.data() } as CompanyProfile;

      const isCv = p.clientType === 'CV' || p.companyType === 'CV';
      const clientType = isCv ? 'CV' : (p.clientType || 'PT');
      const companyName = p.companyName ? this.formatCompanyName(p.companyName, clientType) : '';
      const searchName = companyName.toLowerCase().trim();
      const city = p.domicile || p.newAddress?.city || '';

      const establishmentYear = p.establishmentDeedDate
        ? new Date(p.establishmentDeedDate).getFullYear().toString()
        : ((p as any).establishmentYear || '');

      const entry: ClientDirectoryEntry = {
        id: clientId,
        clientId: clientId,
        companyName,
        searchName,
        searchTokens: CompanyService.generateSearchTokens(companyName),
        clientType,
        companyType: isCv ? 'CV' : (p.companyType || 'PT_LOKAL'),
        domicile: city,
        establishmentDeedDate: p.establishmentDeedDate || '',
        establishmentYear,
        updatedAt: p.updatedAt || new Date().toISOString(),
        isArchived: !!p.isArchived,
        npwp: p.npwp || '',
        kbliItems: (p.kbliItems || []).map((k: any) => ({
          code: k.code || k.kode || (typeof k === 'string' ? k : ''),
          name: k.name || k.judul || ''
        })),
        syncStatus: 'SYNC_FAILED' // assume fail initially until confirmed by D1
      };

      // 1. Save to Firestore client_directory with temporary SYNC_FAILED state
      await setDoc(doc(db, 'client_directory', clientId), sanitizeForFirestore(entry), { merge: true });

      // 2. Sync to Cloudflare D1
      try {
        const headers = await getAuthHeaders();
        const response = await fetch(getApiUrl('/api/clients'), {
          method: 'POST',
          headers,
          body: JSON.stringify(entry)
        });

        if (!response.ok) {
          const errText = await response.text();
          throw new Error(`Cloudflare D1 sync HTTP ${response.status}: ${errText}`);
        }

        // 3. Update Firestore client_directory to SYNCED
        entry.syncStatus = 'SYNCED';
        await setDoc(doc(db, 'client_directory', clientId), sanitizeForFirestore(entry), { merge: true });
        CompanyService.upsertDirectoryCacheEntry(entry);
      } catch (d1Err: any) {
        console.error('[CompanyService] D1 Client Directory sync failed:', d1Err);
        // Ensure Firestore remains marked as SYNC_FAILED
        entry.syncStatus = 'SYNC_FAILED';
        await setDoc(doc(db, 'client_directory', clientId), sanitizeForFirestore(entry), { merge: true });
        CompanyService.clearCache();
        throw new Error(`Gagal Sinkronisasi Database D1: ${d1Err?.message || d1Err}`);
      }
    } catch (err: any) {
      console.warn('[CompanyService] Error in syncClientDirectoryEntry:', err);
      throw err;
    }
  }

  /**
   * Fetch a single full company profile from profiles/{clientId}
   */
  static async getCompanyProfile(clientId: string, bypassCache: boolean = false): Promise<CompanyProfile | null> {
    if (!bypassCache && CompanyService.profileDocsCache.has(clientId)) {
      console.log(
        `[ClientProfile]\n` +
        `clientId: ${clientId}\n` +
        `cache: HIT\n` +
        `network: NO\n` +
        `reads: 0`
      );
      return CompanyService.profileDocsCache.get(clientId)!;
    }

    if (bypassCache) {
      CompanyService.profileDocsCache.delete(clientId);
    }

    console.log(
      `[ClientProfile]\n` +
      `clientId: ${clientId}\n` +
      `cache: MISS\n` +
      `network: YES\n` +
      `reads: 1`
    );

    try {
      const ref = doc(db, 'profiles', clientId);
      const snap = await getDoc(ref);
      let profile: CompanyProfile | null = null;
      if (snap.exists()) {
        profile = { id: snap.id, ...snap.data() } as CompanyProfile;
      } else {
        const cpSnap = await getDoc(doc(db, 'company_profiles', clientId));
        if (cpSnap.exists()) {
          profile = { id: cpSnap.id, ...cpSnap.data() } as CompanyProfile;
        }
      }
      if (profile) {
        CompanyService.profileDocsCache.set(clientId, profile);
      }
      return profile;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `profiles/${clientId}`);
      return null;
    }
  }

  /**
   * Loads visible client profiles together and reuses the same per-client cache
   * as getCompanyProfile. This avoids one Firestore request per project row.
   */
  static async getCompanyProfilesByIds(clientIds: string[]): Promise<Map<string, CompanyProfile>> {
    const profileMap = new Map<string, CompanyProfile>();
    const uniqueIds = Array.from(new Set(clientIds.filter(Boolean)));
    const missingIds: string[] = [];

    uniqueIds.forEach((clientId) => {
      const cached = CompanyService.profileDocsCache.get(clientId);
      if (cached) profileMap.set(clientId, cached);
      else missingIds.push(clientId);
    });

    if (missingIds.length === 0) return profileMap;

    const loadProfiles = async (collectionName: string, ids: string[]) => {
      for (let index = 0; index < ids.length; index += 30) {
        const chunk = ids.slice(index, index + 30);
        const snapshot = await getDocs(query(collection(db, collectionName), where(documentId(), 'in', chunk)));
        snapshot.docs.forEach((profileDoc) => {
          const profile = { id: profileDoc.id, ...profileDoc.data() } as CompanyProfile;
          profileMap.set(profileDoc.id, profile);
          CompanyService.profileDocsCache.set(profileDoc.id, profile);
        });
      }
    };

    try {
      await loadProfiles('profiles', missingIds);
    } catch (error) {
      console.warn('[CompanyService] Batch profile lookup failed:', error);
    }

    const unresolvedIds = missingIds.filter((clientId) => !profileMap.has(clientId));
    if (unresolvedIds.length > 0) {
      try {
        await loadProfiles('company_profiles', unresolvedIds);
      } catch (error) {
        console.warn('[CompanyService] Legacy batch profile lookup failed:', error);
      }
    }

    return profileMap;
  }

  /**
   * Explicit migration tool runner for client_directory backfill
   */
  static async runClientDirectoryMigration(isDryRun: boolean = false, addLog?: (msg: string) => void): Promise<{
    existingProfilesCount: number;
    dirBeforeCount: number;
    dirAfterCount: number;
    syncedCount: number;
  }> {
    const log = (msg: string) => {
      console.log(`[ClientDirectory Migration] ${msg}`);
      if (addLog) addLog(msg);
    };

    log(`=== MIGRATION CLIENT DIRECTORY (${isDryRun ? 'DRY RUN' : 'EXECUTE'}) ===`);

    const profilesSnap = await getDocs(collection(db, 'profiles'));
    const existingProfilesCount = profilesSnap.size;
    log(`Jumlah profile existing: ${existingProfilesCount}`);

    const dirBeforeSnap = await getDocs(collection(db, 'client_directory'));
    const dirBeforeCount = dirBeforeSnap.size;
    log(`Jumlah client_directory sebelum migration: ${dirBeforeCount}`);

    if (isDryRun) {
      log(`[DRY RUN] Would sync ${existingProfilesCount} profiles to client_directory.`);
      return {
        existingProfilesCount,
        dirBeforeCount,
        dirAfterCount: dirBeforeCount,
        syncedCount: existingProfilesCount
      };
    }

    let syncedCount = 0;
    const chunks: any[][] = [];
    let currentChunk: any[] = [];

    profilesSnap.forEach(d => {
      currentChunk.push({ id: d.id, ...d.data() });
      if (currentChunk.length >= 400) {
        chunks.push(currentChunk);
        currentChunk = [];
      }
    });
    if (currentChunk.length > 0) chunks.push(currentChunk);

    for (const chunk of chunks) {
      const batch = writeBatch(db);
      for (const p of chunk) {
        const isCv = p.clientType === 'CV' || p.companyType === 'CV';
        const clientType = isCv ? 'CV' : (p.clientType || 'PT');
        const companyName = p.companyName ? this.formatCompanyName(p.companyName, clientType) : '';
        const searchName = companyName.toLowerCase().trim();
        const city = p.domicile || p.newAddress?.city || '';

        const establishmentYear = p.establishmentDeedDate
          ? new Date(p.establishmentDeedDate).getFullYear().toString()
          : (p.establishmentYear || '');

        const dirDocRef = doc(db, 'client_directory', p.id);
        const entry: ClientDirectoryEntry = {
          id: p.id,
          clientId: p.id,
          companyName,
          searchName,
          searchTokens: CompanyService.generateSearchTokens(companyName),
          clientType,
          companyType: isCv ? 'CV' : (p.companyType || 'PT_LOKAL'),
          domicile: city,
          establishmentDeedDate: p.establishmentDeedDate || '',
          establishmentYear,
          updatedAt: p.updatedAt || new Date().toISOString(),
          isArchived: !!p.isArchived,
          npwp: p.npwp || '',
          kbliItems: (p.kbliItems || []).map((k: any) => ({
            code: k.code || k.kode || (typeof k === 'string' ? k : ''),
            name: k.name || k.judul || ''
          }))
        };

        batch.set(dirDocRef, sanitizeForFirestore(entry), { merge: true });
        syncedCount++;
      }
      await batch.commit();
    }

    const dirAfterSnap = await getDocs(collection(db, 'client_directory'));
    const dirAfterCount = dirAfterSnap.size;

    log(`Jumlah client_directory setelah migration: ${dirAfterCount}`);
    log(`Jumlah data yang berhasil disinkronkan: ${syncedCount}`);

    CompanyService.clearCache();
    return {
      existingProfilesCount,
      dirBeforeCount,
      dirAfterCount,
      syncedCount
    };
  }

  /**
   * One-time backfill utility to populate searchTokens for existing client_directory entries.
   */
  static async backfillSearchTokens(isDryRun: boolean = false, addLog?: (msg: string) => void): Promise<{
    total: number;
    backfilled: number;
    alreadyOk: number;
    failed: number;
  }> {
    const log = (msg: string) => {
      console.log(`[Backfill SearchTokens] ${msg}`);
      if (addLog) addLog(msg);
    };

    log(`=== BACKFILL SEARCH TOKENS (${isDryRun ? 'DRY RUN' : 'EXECUTE'}) ===`);

    try {
      const colRef = collection(db, 'client_directory');
      const snap = await getDocs(colRef);
      const totalDocs = snap.size;
      log(`Total documents in client_directory: ${totalDocs}`);

      let alreadyOk = 0;
      let backfilled = 0;
      let failed = 0;

      const docsToUpdate: { docId: string; tokens: string[]; name: string }[] = [];

      snap.forEach(docSnap => {
        const data = docSnap.data() as ClientDirectoryEntry;
        const companyName = data.companyName || '';
        const existingTokens = data.searchTokens;
        const expectedTokens = CompanyService.generateSearchTokens(companyName);

        let isCorrect = Array.isArray(existingTokens) && existingTokens.length === expectedTokens.length;
        if (isCorrect && existingTokens) {
          const existingSet = new Set(existingTokens);
          for (const t of expectedTokens) {
            if (!existingSet.has(t)) {
              isCorrect = false;
              break;
            }
          }
        }

        if (isCorrect) {
          alreadyOk++;
        } else {
          docsToUpdate.push({
            docId: docSnap.id,
            tokens: expectedTokens,
            name: companyName
          });
        }
      });

      log(`Documents already having correct searchTokens: ${alreadyOk}`);
      log(`Documents needing backfill update: ${docsToUpdate.length}`);

      if (isDryRun) {
        log(`[DRY RUN] Would update ${docsToUpdate.length} documents.`);
        if (docsToUpdate.length > 0) {
          log(`Sample document backfill: ID ${docsToUpdate[0].docId} ("${docsToUpdate[0].name}") -> ${JSON.stringify(docsToUpdate[0].tokens.slice(0, 8))}...`);
        }
        return {
          total: totalDocs,
          backfilled: 0,
          alreadyOk,
          failed: 0
        };
      }

      // Execute updates in batches of 400 (safe limit is 500)
      const batchSize = 400;
      for (let i = 0; i < docsToUpdate.length; i += batchSize) {
        const chunk = docsToUpdate.slice(i, i + batchSize);
        const batch = writeBatch(db);

        for (const item of chunk) {
          const docRef = doc(db, 'client_directory', item.docId);
          batch.update(docRef, { searchTokens: item.tokens });
        }

        try {
          await batch.commit();
          backfilled += chunk.length;
          log(`Successfully updated batch: ${backfilled} / ${docsToUpdate.length}`);
        } catch (batchErr: any) {
          console.error('[CompanyService] Batch commit failed during backfill:', batchErr);
          failed += chunk.length;
          log(`FAILED batch of ${chunk.length} documents. Error: ${batchErr?.message || batchErr}`);
        }
      }

      log(`=== BACKFILL SUMMARY ===`);
      log(`Total processed: ${totalDocs}`);
      log(`Already correct: ${alreadyOk}`);
      log(`Successfully backfilled: ${backfilled}`);
      log(`Failed: ${failed}`);

      CompanyService.clearCache();

      return {
        total: totalDocs,
        backfilled,
        alreadyOk,
        failed
      };
    } catch (err: any) {
      log(`FATAL ERROR during backfill: ${err?.message || err}`);
      throw err;
    }
  }

  /**
   * Fetch lightweight client directory entries from D1 Database.
   */
  static async getClientDirectory(options?: {
    clientType?: string;
    isArchived?: boolean;
    searchQuery?: string;
    limit?: number | 'all';
  }): Promise<ClientDirectoryEntry[]> {
    try {
      let items: ClientDirectoryEntry[] = [];
      const fetchLimit = options?.limit === 'all' ? 10000 : (options?.limit || 15);
      
      // Only use cache if we previously fetched everything (limit 10000)
      if (CompanyService.directoryCache && CompanyService.directoryCache.length > 0 && fetchLimit === 10000) {
        items = [...CompanyService.directoryCache];
      } else {
        const urlStr = getApiUrl('/api/clients') + `?limit=${fetchLimit}`;
        const res = await fetch(urlStr);
        if (!res.ok) {
          throw new Error(`D1 getClientDirectory returned HTTP ${res.status}`);
        }
        const json = await res.json();
        items = json.clients || [];
        
        // Cache only if we fetched the full list
        if (fetchLimit === 10000) {
          CompanyService.directoryCache = items;
        }
      }

      if (options?.clientType && options.clientType !== 'all') {
        items = items.filter(item => (item.clientType || 'PT') === options.clientType);
      }

      if (options?.isArchived !== undefined) {
        items = items.filter(item => !!item.isArchived === options.isArchived);
      }

      if (options?.searchQuery) {
        const q = options.searchQuery.toLowerCase().trim();
        items = items.filter(item => {
          const formatted = (item.companyName || '').toLowerCase();
          const searchN = (item.searchName || '').toLowerCase();
          return formatted.includes(q) || searchN.includes(q);
        });
      }

      return items;
    } catch (err) {
      console.error('[CompanyService] Error reading client_directory from D1:', err);
      throw err;
    }
  }

  /**
   * Fetch paginated client directory entries using D1 server-side pagination.
   */
  static async getClientDirectoryPage(options?: ClientDirectoryPageOptions): Promise<ClientDirectoryPageResult> {
    const clientType = options?.clientType || 'all';
    const showArchived = !!options?.showArchived;
    const searchQuery = (options?.searchQuery || '').trim();
    const pageSize = options?.pageSize || 10;
    const pageNum = options?.page || 1;

    const cacheKey = `${clientType}_${showArchived ? 'archived' : 'active'}_${searchQuery}_${pageSize}_${pageNum}`;

    if (CompanyService.pageCache.has(cacheKey)) {
      const cached = CompanyService.pageCache.get(cacheKey)!;
      return { ...cached, fromCache: true };
    }

    try {
      const queryParams = new URLSearchParams();
      queryParams.set('limit', String(pageSize + 1));
      queryParams.set('offset', String((pageNum - 1) * pageSize));
      queryParams.set('archived', showArchived ? 'true' : 'false');
      if (clientType !== 'all') {
        queryParams.set('clientType', clientType);
      }
      if (searchQuery) {
        queryParams.set('q', searchQuery);
      }

      const urlStr = getApiUrl('/api/clients') + '?' + queryParams.toString();
      const res = await fetch(urlStr);
      if (!res.ok) {
        throw new Error(`D1 getClientDirectoryPage returned HTTP ${res.status}`);
      }
      const json = await res.json();
      let items: ClientDirectoryEntry[] = json.clients || [];

      // Local filtering for establishmentYear if present and not 'all'
      if (options?.establishmentYear && options.establishmentYear !== 'all') {
        items = items.filter(item => item.establishmentYear === options.establishmentYear);
      }

      const hasMore = items.length > pageSize;
      const visibleItems = items.slice(0, pageSize);

      // Generate a dummy lastDoc so that CompanyPage's cursor navigation works seamlessly
      const dummyLastDoc = { id: 'page_' + pageNum };

      const result: ClientDirectoryPageResult = {
        items: visibleItems,
        lastDoc: dummyLastDoc,
        hasMore,
        fromCache: false
      };

      CompanyService.pageCache.set(cacheKey, result);

      if (process.env.NODE_ENV !== 'production') {
        console.log('[ClientList]');
        console.log(`search: ${searchQuery}`);
        console.log(`page: ${pageNum}`);
        console.log(`documents: ${items.length}`);
        console.log('cache: MISS');
        console.log('network: YES');
        console.log('profileReads: 0');
        console.log('writes: 0');
      }

      return result;
    } catch (err: any) {
      console.error('[CompanyService] D1 query error in getClientDirectoryPage:', err?.message || err);
      throw err;
    }
  }

  /**
   * Search client directory entries server-side using D1 database with limit to keep reads extremely low.
   */
  static async searchClientDirectory(searchQuery: string, limitCount = 15): Promise<ClientDirectoryEntry[]> {
    try {
      const queryParams = new URLSearchParams();
      queryParams.set('q', searchQuery.trim());
      queryParams.set('limit', String(limitCount));
      queryParams.set('archived', 'false');

      const urlStr = getApiUrl('/api/clients/search') + '?' + queryParams.toString();
      const res = await fetch(urlStr);
      if (!res.ok) {
        throw new Error(`D1 searchClientDirectory returned HTTP ${res.status}`);
      }
      const json = await res.json();
      return json.clients || [];
    } catch (err: any) {
      console.warn('[CompanyService] Error in D1 searchClientDirectory:', err);
      throw err;
    }
  }

  /**
   * Fast profiles loader prioritizing memory cache and Firestore SDK cache.
   * Prevents unnecessary network collection scans.
   */
  static async getCompaniesFast(options?: { cacheOnly?: boolean }): Promise<CompanyProfile[]> {
    if (CompanyService.profilesCache && CompanyService.profilesCache.length > 0) {
      return CompanyService.profilesCache;
    }

    try {
      const snap = await getDocsFromCache(collection(db, 'profiles'));
      if (!snap.empty) {
        const loaded: CompanyProfile[] = [];
        snap.forEach(docSnap => {
          loaded.push({ id: docSnap.id, ...docSnap.data() } as CompanyProfile);
        });
        CompanyService.profilesCache = loaded;
        return loaded;
      }
    } catch (e) {
      // SDK Cache miss
    }

    if (options?.cacheOnly) {
      return CompanyService.profilesCache || [];
    }

    return CompanyService.getCompanies();
  }

  /**
   * Alias for getCompaniesFast / getCompanies to load all company profiles
   */
  static async getAllCompanyProfiles(): Promise<CompanyProfile[]> {
    return CompanyService.getCompaniesFast();
  }

  /**
   * Fetch all PT (Company) Profiles
   */
  static async getCompanies(forceRefresh = false): Promise<CompanyProfile[]> {
    if (CompanyService.profilesCache && CompanyService.profilesCache.length > 0 && !forceRefresh) {
      console.log(`[QuotationPerformance] Cache HIT - getCompanies returned ${CompanyService.profilesCache.length} cached profiles.`);
      return CompanyService.profilesCache;
    }

    const startTime = performance.now();
    try {
      const snap = await getDocs(collection(db, 'profiles'));
      const loaded: CompanyProfile[] = [];
      snap.forEach(docSnap => {
        loaded.push({ id: docSnap.id, ...docSnap.data() } as CompanyProfile);
      });
      CompanyService.profilesCache = loaded;
      const duration = (performance.now() - startTime).toFixed(2);
      console.log(`[QuotationPerformance] Network READ - getCompanies loaded ${loaded.length} profiles from network. Time: ${duration}ms. Reads: ${loaded.length}. Status: SUCCESS`);
      return loaded;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'profiles');
      throw error;
    }
  }

  /**
   * Fetch all CV Profiles (now loaded from profiles collection for backward compatibility)
   */
  static async getCvCompanies(forceRefresh = false): Promise<CompanyProfile[]> {
    if (CompanyService.profilesCache && CompanyService.profilesCache.length > 0 && !forceRefresh) {
      const loaded = CompanyService.profilesCache.filter(p => p.clientType === 'CV' || p.companyType === 'CV');
      console.log(`[QuotationPerformance] Cache HIT - getCvCompanies filtered ${loaded.length} cached CV profiles.`);
      return loaded;
    }

    const startTime = performance.now();
    try {
      const snap = await getDocs(collection(db, 'profiles'));
      const loaded: CompanyProfile[] = [];
      snap.forEach(docSnap => {
        const data = docSnap.data();
        if (data.clientType === 'CV' || data.companyType === 'CV') {
          loaded.push({ id: docSnap.id, ...data } as CompanyProfile);
        }
      });
      const duration = (performance.now() - startTime).toFixed(2);
      console.log(`[QuotationPerformance] Network READ - getCvCompanies loaded ${loaded.length} CV profiles from network. Time: ${duration}ms. Reads: ${loaded.length}. Status: SUCCESS`);
      return loaded;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'profiles');
      throw error;
    }
  }

  /**
   * Helper to format company name: Uppercase and add type prefix if needed
   */
  static formatCompanyName(name: string, clientType?: string): string {
    if (!name) return '';
    return formatCompanyNameHelper(name, clientType);
  }

  /**
    * Save (set with merge) a Company Profile
    */
  static async saveCompany(companyId: string, data: Partial<CompanyProfile>, isCv?: boolean): Promise<{ d1Synced: boolean; driveSynced: boolean }> {
    const isCvCompany = isCv || data.clientType === 'CV' || data.companyType === 'CV';
    const collectionName = 'profiles';
    const clientType = isCvCompany ? 'CV' : (data.clientType || 'PT');
    const companyType = isCvCompany ? 'CV' : (data.companyType || 'PT_LOKAL');
    const preparedData = {
      ...data,
      clientType,
      companyType,
      companyName: data.companyName ? this.formatCompanyName(data.companyName, clientType) : undefined
    };

    console.log('[Client Save] Starting save', {
      companyId,
      companyName: preparedData.companyName
    });

    const docRef = doc(db, collectionName, companyId);
    let oldCompanyName: string | undefined;

    try {
      // 0. Sinkronisasi identitas individu ke Master Database Orang Terpusat (people)
      try {
        await this.syncPeopleFromCompany(companyId, preparedData.companyName || '', clientType, preparedData);
      } catch (peopleSyncErr) {
        console.warn('[CompanyService] Warning syncing individuals to master people collection:', peopleSyncErr);
      }

      // 1. Save Firestore transaction
      await runTransaction(db, async (transaction) => {
        const docSnap = await transaction.get(docRef);
        const oldData = docSnap.exists() ? docSnap.data() as CompanyProfile : null;
        oldCompanyName = oldData?.companyName;
        const oldClientType = oldData?.clientType || 'PT';

        const qName = preparedData.companyName ? preparedData.companyName.trim().toUpperCase() : '';

        if (qName) {
          const isNameUnchanged = oldCompanyName && oldCompanyName.trim().toUpperCase() === qName && oldClientType === clientType;

          if (!isNameUnchanged) {
            const oldKey = oldCompanyName ? getUniqueClientKey(oldClientType, oldCompanyName) : '';
            const newKey = getUniqueClientKey(clientType, qName);

            // Fetch the new key's claim state
            const keyDocRef = doc(db, 'client_unique_keys', newKey);
            const keyDocSnap = await transaction.get(keyDocRef);

            if (keyDocSnap.exists()) {
              const keyData = keyDocSnap.data();
              if (keyData.clientId !== companyId) {
                throw new Error(`KLIEN_NAME_EXISTS:${preparedData.companyName}`);
              }
            } else {
              // Lock the new key
              transaction.set(keyDocRef, {
                clientId: companyId,
                clientType: clientType,
                normalizedName: normalizeCompanyName(qName),
                companyName: qName,
                createdAt: new Date().toISOString()
              });

              // Release the old key if we were renaming
              if (oldCompanyName && oldKey && oldKey !== newKey) {
                const oldKeyDocRef = doc(db, 'client_unique_keys', oldKey);
                transaction.delete(oldKeyDocRef);
              }
            }
          }
        }

        // Save company profile in transaction
        transaction.set(docRef, sanitizeForFirestore(preparedData), { merge: true });
      });

      console.log('[Client Save] Firestore transaction success');
      console.log('[Client Save] Firestore profile saved');

      // 2. Clear cache (direktori dipertahankan, entri diperbarui saat sync)
      CompanyService.clearCacheKeepDirectory();

      // 3. Sync directory secara terpisah
      let d1Synced = true;
      console.log('[Client Save] D1 directory sync starting');
      try {
        await this.syncClientDirectoryEntry(companyId, preparedData);
        console.log('[Client Save] D1 directory sync success');
      } catch (syncError) {
        d1Synced = false;
        console.error(
          '[Client Save] Profile saved but D1 sync failed:',
          syncError
        );
        // Jangan throw error yang membatalkan save profile
      }

      // 4. Drive folder juga tidak boleh membatalkan save profile,
      // tapi kegagalannya harus sampai ke user (folder Drive bisa tertinggal
      // dengan nama lama / belum terbentuk).
      let driveSynced = true;
      if (preparedData.companyName) {
        try {
          await this.handleRenameOrEnsureFolder(companyId, oldCompanyName, preparedData.companyName, clientType);
        } catch (driveError) {
          driveSynced = false;
          console.warn(
            '[Client Save] Profile saved but Drive sync failed:',
            driveError
          );
        }
      }

      return { d1Synced, driveSynced };
    } catch (firestoreError: any) {
      console.error('[Client Save] Failed at:', firestoreError);
      if (firestoreError instanceof Error && firestoreError.message.startsWith('KLIEN_NAME_EXISTS:')) {
        throw firestoreError;
      }
      handleFirestoreError(firestoreError, OperationType.WRITE, `${collectionName}/${companyId}`);
      throw firestoreError;
    }
  }

  /**
   * Helper to rename or ensure Google Drive folder
   */
  private static async handleRenameOrEnsureFolder(companyId: string, oldCompanyName: string | undefined, newCompanyName: string, clientType: string) {
    try {
      const { auth } = await import('../lib/firebase');
      let token = '';
      if (auth.currentUser) {
        token = await auth.currentUser.getIdToken();
      }

      const formattedNewName = this.formatCompanyName(newCompanyName, clientType);
      const formattedOldName = oldCompanyName ? this.formatCompanyName(oldCompanyName, clientType) : undefined;

      if (formattedOldName && formattedOldName !== formattedNewName) {
        console.log(`[CompanyService] Renaming Drive folder from "${formattedOldName}" to "${formattedNewName}"`);
        await fetch(getApiUrl('/api/v2/drive/rename-client-folder'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            oldCompanyName: formattedOldName,
            newCompanyName: formattedNewName,
            clientType
          })
        });
      } else {
        console.log(`[CompanyService] Ensuring Drive folder for "${formattedNewName}"`);
        await fetch(getApiUrl('/api/v2/drive/ensure-client-folder'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            clientId: companyId,
            companyName: formattedNewName,
            clientType
          })
        });
      }
    } catch (e) {
      console.warn("[CompanyService] Failed to rename or ensure drive folder:", e);
    }
  }

  /**
   * Helper to register/sync individual identities into the centralized People Database
   * and backfill personId onto company shareholder and management records.
   */
  private static async syncPeopleFromCompany(
    companyId: string,
    companyName: string,
    clientType: string,
    data: Partial<CompanyProfile>
  ): Promise<void> {
    const lists = [
      { arr: data.shareholders, defaultRole: 'PEMEGANG_SAHAM' },
      { arr: data.oldManagementItems, defaultRole: 'PENGURUS' },
      { arr: data.newManagementItems, defaultRole: 'PENGURUS' },
      { arr: (data as any).managementItems, defaultRole: 'PENGURUS' },
      { arr: (data as any).peseros, defaultRole: 'PESERO' }
    ];

    for (const { arr, defaultRole } of lists) {
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        if (!item || !item.nik) continue;
        if (item.shareholderType === 'BADAN_HUKUM' || item.isBadanHukum) continue;
        
        const cleanNik = normalizeNik(item.nik);
        if (!isValidNik(cleanNik)) continue;

        try {
          let person = await PersonService.getPersonByNik(cleanNik);
          if (!person) {
            const saved = await PersonService.savePerson({
              personId: item.personId,
              nik: cleanNik,
              name: item.name,
              salutation: item.salutation,
              birthCity: item.birthCity || item.birthPlace,
              birthDate: item.birthDate,
              nationalityType: item.nationalityType,
              nationality: item.nationality,
              occupation: item.occupation,
              address: item.address,
              npwp: item.npwp,
              passportNumber: item.passportNumber,
              kitasNumber: item.kitasNumber
            });
            person = saved.person;
          }

          if (person) {
            item.personId = person.personId;
            const sharesCount = typeof item.sharesOwned === 'number' ? item.sharesOwned : undefined;
            let shareValue: number | undefined = undefined;
            if (sharesCount !== undefined && typeof data.originalSharePrice === 'number' && data.originalSharePrice > 0) {
              shareValue = sharesCount * data.originalSharePrice;
            }
            let ownershipPercentage: number | undefined = undefined;
            if (sharesCount !== undefined && typeof data.originalTotalShares === 'number' && data.originalTotalShares > 0) {
              ownershipPercentage = (sharesCount / data.originalTotalShares) * 100;
            }

            await PersonService.linkPersonToCompany(person.personId, {
              companyId,
              companyName,
              clientType,
              role: item.role || item.position || item.managementPosition || defaultRole,
              sharesOwned: sharesCount,
              shareCount: sharesCount,
              shareValue,
              ownershipPercentage
            });
          }
        } catch (err) {
          console.warn(`[CompanyService] Warning syncing person NIK ${cleanNik} to master people:`, err);
        }
      }
    }
  }

  /**
   * Update a Company Profile
   */
  static async updateCompany(companyId: string, data: Partial<CompanyProfile>, isCv?: boolean): Promise<void> {
    const collectionName = 'profiles';
    try {
      const updateData = { ...data };
      
      const docRef = doc(db, collectionName, companyId);
      const snap = await getDoc(docRef);
      const currentData = (snap.exists() ? snap.data() : {}) as any;
      const oldCompanyName = currentData.companyName;

      const finalType = updateData.clientType || currentData.clientType || 'PT';
      const finalName = updateData.companyName || currentData.companyName || '';
      
      if (finalName) {
        updateData.companyName = this.formatCompanyName(finalName, finalType);
      }

      if (updateData.companyName) {
        const qName = updateData.companyName.trim().toUpperCase();
        const isNameUnchanged = oldCompanyName && oldCompanyName.trim().toUpperCase() === qName;

        if (!isNameUnchanged) {
          const profilesColl = collection(db, collectionName);
          const q = query(profilesColl, where('companyName', '==', qName));
          const querySnap = await getDocs(q);
          
          const duplicate = querySnap.docs.find(docSnap => {
            if (docSnap.id === companyId) return false;
            const docData = docSnap.data();
            return docData.clientType === finalType;
          });

          if (duplicate) {
            throw new Error(`KLIEN_NAME_EXISTS:${updateData.companyName}`);
          }
        }
      }

      await updateDoc(docRef, sanitizeForFirestore(updateData));

      try {
        await this.syncClientDirectoryEntry(companyId, { ...currentData, ...updateData });
      } catch (syncError) {
        console.error('[Client Save] Profile updated but D1 sync failed:', syncError);
      }

      if (updateData.companyName) {
        try {
          await this.handleRenameOrEnsureFolder(companyId, oldCompanyName, updateData.companyName, finalType);
        } catch (driveError) {
          console.warn('[Client Save] Profile updated but Drive sync failed:', driveError);
        }
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('KLIEN_NAME_EXISTS:')) {
        throw error;
      }
      handleFirestoreError(error, OperationType.WRITE, `${collectionName}/${companyId}`);
      throw error;
    }
  }

  /**
   * Archive/unarchive a Profile
   */
  static async archiveCompany(companyId: string, currentStatus: boolean, isCv?: boolean): Promise<boolean> {
    const nextStatus = !currentStatus;
    const collectionName = 'profiles';
    try {
      await updateDoc(doc(db, collectionName, companyId), {
        isArchived: nextStatus
      });
      await updateDoc(doc(db, 'client_directory', companyId), {
        isArchived: nextStatus
      }).catch(() => {});
      CompanyService.clearCache();
      return nextStatus;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${collectionName}/${companyId}`);
      throw error;
    }
  }

  /**
   * Duplicate a Profile
   */
  static async duplicateCompany(company: CompanyProfile, isCv?: boolean): Promise<CompanyProfile> {
    const clientType = company.clientType || 'PT';
    const duplicatedName = this.formatCompanyName(`${company.companyName} (Salinan)`, clientType);
    const newId = crypto.randomUUID();
    const duplicatedProfile: CompanyProfile = {
      ...company,
      id: newId,
      companyName: duplicatedName,
      updatedAt: new Date().toISOString()
    };
    try {
      await this.saveCompany(newId, duplicatedProfile, isCv);
      return duplicatedProfile;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `profiles/${newId}`);
      throw error;
    }
  }

  /**
   * Delete a Profile, all associated projects and uploaded documents,
   * all Firestore records, and its Google Drive folders with detailed failure recovery rollback.
   */
  static async deleteCompany(companyId: string, isCv?: boolean): Promise<void> {
    const collectionName = 'profiles';
    
    // Snapshots for failure recovery
    let clientDirectorySnapshot: any = null;
    let profilesSnapshot: any = null;
    let companyProfilesSnapshot: any = null;
    let cvProfilesSnapshot: any = null;
    let uniqueKeySnapshot: { key: string; data: any } | null = null;
    const projectSnapshots: Array<{ collectionName: string; id: string; data: any }> = [];

    try {
      // 1. Take Snapshots of everything we intend to delete before performing destructive actions
      // 1a. client_directory
      try {
        const snap = await getDoc(doc(db, 'client_directory', companyId));
        if (snap.exists()) {
          clientDirectorySnapshot = snap.data();
        }
      } catch (e) {
        console.warn("[CompanyService] Error snapshotting client_directory:", e);
      }

      // 1b. profiles
      try {
        const snap = await getDoc(doc(db, 'profiles', companyId));
        if (snap.exists()) {
          profilesSnapshot = snap.data();
        }
      } catch (e) {
        console.warn("[CompanyService] Error snapshotting profiles:", e);
      }

      // 1c. company_profiles
      try {
        const snap = await getDoc(doc(db, 'company_profiles', companyId));
        if (snap.exists()) {
          companyProfilesSnapshot = snap.data();
        }
      } catch (e) {
        console.warn("[CompanyService] Error snapshotting company_profiles:", e);
      }

      // 1d. cv_profiles
      try {
        const snap = await getDoc(doc(db, 'cv_profiles', companyId));
        if (snap.exists()) {
          cvProfilesSnapshot = snap.data();
        }
      } catch (e) {
        console.warn("[CompanyService] Error snapshotting cv_profiles:", e);
      }

      // Determine client info
      const profileData = profilesSnapshot || companyProfilesSnapshot || cvProfilesSnapshot;
      const companyName = profileData?.companyName || '';
      const clientType = profileData?.clientType || (isCv ? 'CV' : 'PT');
      const driveFolderId = profileData?.driveFolderId || '';

      // 1e. unique key
      if (companyName) {
        const uniqueKey = getUniqueClientKey(clientType, companyName);
        try {
          const snap = await getDoc(doc(db, 'client_unique_keys', uniqueKey));
          if (snap.exists()) {
            uniqueKeySnapshot = { key: uniqueKey, data: snap.data() };
          }
        } catch (e) {
          console.warn("[CompanyService] Error snapshotting unique key:", e);
        }
      }

      // 1f. clientDirectorySnapshot fallback if not exists
      if (!clientDirectorySnapshot && companyName) {
        const isCvProfile = clientType === 'CV' || isCv;
        const resolvedClientType = isCvProfile ? 'CV' : clientType;
        const resolvedCompName = CompanyService.formatCompanyName(companyName, resolvedClientType);
        const resolvedSearchName = resolvedCompName.toLowerCase().trim();

        clientDirectorySnapshot = {
          id: companyId,
          clientId: companyId,
          companyName: resolvedCompName,
          searchName: resolvedSearchName,
          searchTokens: CompanyService.generateSearchTokens(resolvedCompName),
          clientType: resolvedClientType,
          companyType: isCvProfile ? 'CV' : 'PT_LOKAL',
          domicile: profileData?.domicile || '',
          establishmentDeedDate: profileData?.establishmentDeedDate || '',
          establishmentYear: '',
          updatedAt: new Date().toISOString(),
          isArchived: false,
          npwp: profileData?.npwp || '',
          kbliItems: [],
          syncStatus: 'SYNC_FAILED'
        };
      }

      // 2. Scan & Snapshot Project references before deletion
      const projectCollections = [
        'office_projects',
        'projects',
        'rupst_projects',
        'pendirian_projects'
      ];
      const projectIdsToDelete = new Set<string>();

      for (const colName of projectCollections) {
        try {
          const snap = await getDocs(collection(db, colName));
          snap.forEach(d => {
            const data = d.data();
            if (
              d.id === companyId ||
              data.clientId === companyId ||
              data.selectedProfileId === companyId ||
              data.companyId === companyId ||
              data.metadata?.clientId === companyId
            ) {
              projectIdsToDelete.add(d.id);
              projectSnapshots.push({ collectionName: colName, id: d.id, data });
            }
          });
        } catch (e) {
          console.warn(`[CompanyService] Error scanning/snapshotting projects in ${colName}:`, e);
        }
      }

      // --- DESTRUCTIVE OPERATIONS BEGIN ---

      // 3. Delete from D1 Database first (SAFE: If it fails, no Firestore data is deleted yet!)
      try {
        const headers = await getAuthHeaders();
        const response = await fetch(getApiUrl(`/api/clients?id=${companyId}`), {
          method: 'DELETE',
          headers
        });
        if (!response.ok) {
          const errText = await response.text();
          throw new Error(`D1 delete returned HTTP ${response.status}: ${errText}`);
        }
      } catch (d1Err: any) {
        console.error('[CompanyService] D1 deletion failed before any Firestore action. Aborting.', d1Err);
        throw new Error(`D1_DELETE_FAILED: Gagal menghapus dari D1 database. Operasi dihentikan secara aman tanpa merusak data Firestore. Detail: ${d1Err.message || d1Err}`);
      }

      // 4. Delete Firestore records and related documents
      try {
        // Delete project documents from Firestore
        const { ProjectService } = await import('./ProjectService');
        for (const projId of projectIdsToDelete) {
          console.log(`[CompanyService] Deleting associated project ${projId}...`);
          await ProjectService.deleteProject(projId).catch(err => {
            console.warn(`[CompanyService] Error during project deletion step:`, err);
          });
        }

        // Clean up remaining records in project_uploaded_documents
        try {
          const uploadedDocsCol = collection(db, 'project_uploaded_documents');
          const docRefsToDelete = new Set<string>();
          const qClientSnap = await getDocs(query(uploadedDocsCol, where('clientId', '==', companyId)));
          qClientSnap.forEach(d => docRefsToDelete.add(d.id));

          const qSelSnap = await getDocs(query(uploadedDocsCol, where('selectedProfileId', '==', companyId)));
          qSelSnap.forEach(d => docRefsToDelete.add(d.id));

          const qCompSnap = await getDocs(query(uploadedDocsCol, where('companyId', '==', companyId)));
          qCompSnap.forEach(d => docRefsToDelete.add(d.id));

          for (const projId of Array.from(projectIdsToDelete)) {
            const qProjSnap = await getDocs(query(uploadedDocsCol, where('projectId', '==', projId)));
            qProjSnap.forEach(d => docRefsToDelete.add(d.id));
          }

          for (const docId of Array.from(docRefsToDelete)) {
            await deleteDoc(doc(db, 'project_uploaded_documents', docId)).catch(() => {});
          }
        } catch (e) {
          console.warn("[CompanyService] Error during uploaded docs clean-up:", e);
        }

        // Call backend API to delete client folder from Google Drive (non-blocking / best effort)
        if (companyName) {
          try {
            const { auth } = await import('../lib/firebase');
            let token = '';
            if (auth.currentUser) {
              token = await auth.currentUser.getIdToken();
            }
            await fetch(getApiUrl('/api/v2/drive/delete-client-folder'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
              },
              body: JSON.stringify({
                clientId: companyId,
                companyName,
                clientType,
                driveFolderId
              })
            });
          } catch (e) {
            console.warn("[CompanyService] Error during Drive deletion step:", e);
          }
        }

        // Delete profile keys and document entries
        if (companyName) {
          const key = getUniqueClientKey(clientType, companyName);
          await deleteDoc(doc(db, 'client_unique_keys', key)).catch(() => {});
        }
        await deleteDoc(doc(db, 'profiles', companyId));
        await deleteDoc(doc(db, 'company_profiles', companyId));
        await deleteDoc(doc(db, 'cv_profiles', companyId));
        await deleteDoc(doc(db, 'client_directory', companyId));

        CompanyService.clearCache();
      } catch (firestoreErr: any) {
        console.error('[CompanyService] Deletion failed during Firestore operations, starting rollback...', firestoreErr);

        // --- ROLLBACK / FAILURE RECOVERY ACTIONS ---
        let rollbackD1Success = false;
        let rollbackFirestoreSuccess = true;

        // A. Restore Cloudflare D1
        if (clientDirectorySnapshot) {
          try {
            const headers = await getAuthHeaders();
            const restoreResponse = await fetch(getApiUrl('/api/clients'), {
              method: 'POST',
              headers,
              body: JSON.stringify({
                ...clientDirectorySnapshot,
                syncStatus: 'SYNC_FAILED'
              })
            });
            if (restoreResponse.ok) {
              rollbackD1Success = true;
            }
          } catch (rErr) {
            console.error('[CompanyService] Rollback D1 failed:', rErr);
          }
        }

        // B. Restore Firestore client_directory and Profiles
        try {
          if (clientDirectorySnapshot) {
            await setDoc(doc(db, 'client_directory', companyId), {
              ...clientDirectorySnapshot,
              syncStatus: 'DELETE_RECOVERY_REQUIRED'
            }, { merge: true });
          }
          if (profilesSnapshot) {
            await setDoc(doc(db, 'profiles', companyId), profilesSnapshot);
          }
          if (companyProfilesSnapshot) {
            await setDoc(doc(db, 'company_profiles', companyId), companyProfilesSnapshot);
          }
          if (cvProfilesSnapshot) {
            await setDoc(doc(db, 'cv_profiles', companyId), cvProfilesSnapshot);
          }
          if (uniqueKeySnapshot) {
            await setDoc(doc(db, 'client_unique_keys', uniqueKeySnapshot.key), uniqueKeySnapshot.data);
          }
          // Restore projects
          for (const proj of projectSnapshots) {
            await setDoc(doc(db, proj.collectionName, proj.id), proj.data);
          }
        } catch (fsRollbackErr) {
          console.error('[CompanyService] Rollback Firestore documents failed:', fsRollbackErr);
          rollbackFirestoreSuccess = false;
        }

        CompanyService.clearCache();

        if (!rollbackD1Success || !rollbackFirestoreSuccess) {
          throw new Error('Penghapusan klien gagal di tengah jalan dan pemulihan data tidak lengkap. Status ditandai DELETE_RECOVERY_REQUIRED.');
        } else {
          throw new Error(`Gagal menyelesaikan penghapusan klien di Firestore: ${firestoreErr.message || firestoreErr}. Data berhasil dipulihkan (rollback) secara otomatis.`);
        }
      }
    } catch (error: any) {
      if (error.message && (error.message.startsWith('D1_DELETE_FAILED') || error.message.includes('DELETE_RECOVERY_REQUIRED') || error.message.includes('dipulihkan'))) {
        throw error;
      }
      handleFirestoreError(error, OperationType.DELETE, `profiles/${companyId}`);
      throw error;
    }
  }

  /**
   * Merge one or more source companies into a target company
   * without losing associated projects or key profiles data.
   */
  static async mergeCompanies(targetId: string, sourceIds: string[]): Promise<{ projectsMerged: number }> {
    const collectionName = 'profiles';
    let projectsMerged = 0;
    try {
      // 1. Fetch Target Profile
      const targetRef = doc(db, collectionName, targetId);
      const targetSnap = await getDoc(targetRef);
      if (!targetSnap.exists()) {
        throw new Error('Klien utama (target) tidak ditemukan.');
      }
      const targetData = targetSnap.data() as CompanyProfile;

      // 2. Fetch Source Profiles & Merge Fields
      const mergedFields: Partial<CompanyProfile> = {};
      
      for (const sourceId of sourceIds) {
        if (sourceId === targetId) continue;
        const sourceRef = doc(db, collectionName, sourceId);
        const sourceSnap = await getDoc(sourceRef);
        if (!sourceSnap.exists()) continue;
        const sourceData = sourceSnap.data() as CompanyProfile;

        // Loop through keys and fill empty target fields with source fields
        Object.keys(sourceData).forEach((key) => {
          const k = key as keyof CompanyProfile;
          const targetVal = targetData[k];
          const sourceVal = sourceData[k];

          if (sourceVal !== undefined && sourceVal !== null && sourceVal !== '') {
            // If target value is missing/empty, adopt the source value
            if (targetVal === undefined || targetVal === null || targetVal === '' || (Array.isArray(targetVal) && targetVal.length === 0)) {
              (mergedFields as any)[k] = sourceVal;
            } else if (Array.isArray(targetVal) && Array.isArray(sourceVal)) {
              // For arrays like shareholders or kblis, combine unique items
              if (k === 'shareholders') {
                const targetSH = targetVal as any[];
                const sourceSH = sourceVal as any[];
                // Basic deduplication of shareholders based on name or id
                const combinedSH = [...targetSH];
                sourceSH.forEach(sh => {
                  const exists = targetSH.some(t => t.name === sh.name || t.id === sh.id);
                  if (!exists) combinedSH.push(sh);
                });
                (mergedFields as any)[k] = combinedSH;
              } else if (k === 'kbliItems') {
                const targetKbli = targetVal as any[];
                const sourceKbli = sourceVal as any[];
                const combinedKbli = [...targetKbli];
                sourceKbli.forEach(kb => {
                  const exists = targetKbli.some(t => (t.kode || t) === (kb.kode || kb));
                  if (!exists) combinedKbli.push(kb);
                });
                (mergedFields as any)[k] = combinedKbli;
              }
            }
          }
        });
      }

      // Save updated Target profile
      if (Object.keys(mergedFields).length > 0) {
        await updateDoc(targetRef, sanitizeForFirestore(mergedFields));
        await this.syncClientDirectoryEntry(targetId, { ...targetData, ...mergedFields });
      }

      // 3. Scan & Reassociate Project Collections
      const projectCollections = [
        'office_projects',
        'projects',
        'rupst_projects',
        'pendirian_projects'
      ];

      for (const colName of projectCollections) {
        try {
          const colRef = collection(db, colName);
          const snap = await getDocs(colRef);
          
          for (const d of snap.docs) {
            const data = d.data();
            const projId = d.id;
            
            // Check if this project matches any of the source IDs
            const matchesSource = sourceIds.some(sourceId => 
              projId === sourceId ||
              data.clientId === sourceId ||
              data.selectedProfileId === sourceId ||
              data.companyId === sourceId ||
              data.metadata?.clientId === sourceId
            );

            if (matchesSource) {
              const updates: any = {};
              if (data.clientId && sourceIds.includes(data.clientId)) updates.clientId = targetId;
              if (data.selectedProfileId && sourceIds.includes(data.selectedProfileId)) updates.selectedProfileId = targetId;
              if (data.companyId && sourceIds.includes(data.companyId)) updates.companyId = targetId;
              if (data.metadata?.clientId && sourceIds.includes(data.metadata?.clientId)) {
                updates.metadata = { ...data.metadata, clientId: targetId };
              }
              
              if (Object.keys(updates).length > 0) {
                await updateDoc(doc(db, colName, projId), sanitizeForFirestore(updates));
                projectsMerged++;
              }
            }
          }
        } catch (e) {
          console.warn(`[CompanyService] Error updating projects in ${colName} during merge:`, e);
        }
      }

      // 4. Reassociate project_uploaded_documents
      try {
        const uploadedDocsCol = collection(db, 'project_uploaded_documents');
        const docsToUpdate = new Map<string, { ref: any, data: any }>();

        for (const sourceId of sourceIds) {
          // Query by clientId
          const qClient = query(uploadedDocsCol, where('clientId', '==', sourceId));
          const qClientSnap = await getDocs(qClient);
          qClientSnap.forEach(d => {
            docsToUpdate.set(d.id, { ref: d.ref, data: d.data() });
          });

          // Query by selectedProfileId
          const qSel = query(uploadedDocsCol, where('selectedProfileId', '==', sourceId));
          const qSelSnap = await getDocs(qSel);
          qSelSnap.forEach(d => {
            docsToUpdate.set(d.id, { ref: d.ref, data: d.data() });
          });

          // Query by companyId
          const qComp = query(uploadedDocsCol, where('companyId', '==', sourceId));
          const qCompSnap = await getDocs(qComp);
          qCompSnap.forEach(d => {
            docsToUpdate.set(d.id, { ref: d.ref, data: d.data() });
          });
        }

        for (const { ref, data } of Array.from(docsToUpdate.values())) {
          const updates: any = {};
          if (data.clientId && sourceIds.includes(data.clientId)) updates.clientId = targetId;
          if (data.selectedProfileId && sourceIds.includes(data.selectedProfileId)) updates.selectedProfileId = targetId;
          if (data.companyId && sourceIds.includes(data.companyId)) updates.companyId = targetId;
          
          if (Object.keys(updates).length > 0) {
            await updateDoc(ref, sanitizeForFirestore(updates));
          }
        }
      } catch (e) {
        console.warn("[CompanyService] Error updating project_uploaded_documents during merge:", e);
      }

      // 5. Delete source profile documents
      for (const sourceId of sourceIds) {
        if (sourceId === targetId) continue;
        
        try {
          const sourceSnap = await getDoc(doc(db, collectionName, sourceId));
          if (sourceSnap.exists()) {
            const sData = sourceSnap.data();
            const sName = sData.companyName;
            const sType = sData.clientType || 'PT';
            if (sName) {
              const sKey = getUniqueClientKey(sType, sName);
              await deleteDoc(doc(db, 'client_unique_keys', sKey)).catch(() => {});
            }
          }
        } catch (e) {
          console.warn(`[CompanyService] Failed to release unique key for source ${sourceId} during merge:`, e);
        }

        await deleteDoc(doc(db, collectionName, sourceId)).catch(() => {});
        await deleteDoc(doc(db, 'company_profiles', sourceId)).catch(() => {});
        await deleteDoc(doc(db, 'cv_profiles', sourceId)).catch(() => {});
        await deleteDoc(doc(db, 'client_directory', sourceId)).catch(() => {});

        // Delete source profile from D1
        try {
          const headers = await getAuthHeaders();
          await fetch(getApiUrl(`/api/clients?id=${sourceId}`), {
            method: 'DELETE',
            headers
          });
        } catch (d1Err) {
          console.warn(`[CompanyService] Failed to delete merged client ${sourceId} from D1:`, d1Err);
        }
      }
      CompanyService.clearCache();

      return { projectsMerged };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${collectionName}/${targetId}`);
      throw error;
    }
  }

  /**
   * Find duplicate clients in the profiles collection.
   * Returns an array of duplicate groups.
   */
  static async findDuplicateClients(): Promise<{ key: string; profiles: CompanyProfile[] }[]> {
    const profilesColl = collection(db, 'profiles');
    const snap = await getDocs(profilesColl);
    const groups = new Map<string, CompanyProfile[]>();

    snap.forEach((docSnap) => {
      const data = docSnap.data() as CompanyProfile;
      const profile = { id: docSnap.id, ...data };
      if (profile.companyName) {
        const key = getUniqueClientKey(profile.clientType || 'PT', profile.companyName);
        if (!groups.has(key)) {
          groups.set(key, []);
        }
        groups.get(key)!.push(profile);
      }
    });

    const duplicates: { key: string; profiles: CompanyProfile[] }[] = [];
    for (const [key, profiles] of groups.entries()) {
      if (profiles.length > 1) {
        duplicates.push({ key, profiles });
      }
    }
    return duplicates;
  }

  /**
   * Automatically resolve duplicates by merging them into the oldest profile.
   */
  static async resolveDuplicates(
    duplicateGroups: { key: string; profiles: CompanyProfile[] }[],
    isDryRun = false,
    log?: (msg: string) => void
  ): Promise<{ resolvedCount: number; mergedProjectsCount: number }> {
    let resolvedCount = 0;
    let mergedProjectsCount = 0;

    for (const group of duplicateGroups) {
      // Sort by createdAt ascending (oldest first). If createdAt is missing, fall back to id.
      const sorted = [...group.profiles].sort((a, b) => {
        const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return timeA - timeB;
      });

      const survivor = sorted[0];
      const itemsToMerge = sorted.slice(1);
      const sourceIds = itemsToMerge.map((p) => p.id);

      const msg = `[Auto-Merge] Grup "${group.key}": Menetapkan survivor ${survivor.companyName} (${survivor.id}) dan me-merge ${itemsToMerge.length} duplikat: ${itemsToMerge.map(p => `${p.companyName} (${p.id})`).join(', ')}`;
      if (log) log(msg);

      if (!isDryRun) {
        const res = await this.mergeCompanies(survivor.id, sourceIds);
        mergedProjectsCount += res.projectsMerged;
        resolvedCount += itemsToMerge.length;
      }
    }

    return { resolvedCount, mergedProjectsCount };
  }

  /**
   * Run the duplicate audit, merge duplicates, and backfill client_unique_keys for all remaining profiles.
   */
  static async runDuplicateAuditAndBackfill(isDryRun = false, log?: (msg: string) => void): Promise<void> {
    const logger = log || console.log;
    logger(`[Audit] Memulai proses audit duplikat & backfill unique locks...`);

    // 1. Audit and resolve duplicates
    const duplicates = await this.findDuplicateClients();
    logger(`[Audit] Menemukan ${duplicates.length} grup klien duplikat.`);

    if (duplicates.length > 0) {
      if (isDryRun) {
        logger(`[Dry Run] Akan me-merge otomatis ${duplicates.length} grup duplikat.`);
        for (const group of duplicates) {
          logger(`  - Grup "${group.key}": ${group.profiles.length} dokumen.`);
        }
      } else {
        logger(`[Live] Menjalankan auto-merge untuk ${duplicates.length} grup duplikat...`);
        const { resolvedCount, mergedProjectsCount } = await this.resolveDuplicates(duplicates, false, logger);
        logger(`[Live] Auto-merge selesai. Berhasil me-merge ${resolvedCount} dokumen duplikat dan ${mergedProjectsCount} project.`);
      }
    }

    // 2. Backfill client_unique_keys for all profiles
    logger(`[Backfill] Memulai pengisian (backfill) client_unique_keys...`);
    const profilesColl = collection(db, 'profiles');
    const snap = await getDocs(profilesColl);
    let backfillCount = 0;
    let existingCount = 0;

    for (const docSnap of snap.docs) {
      const profile = docSnap.data() as CompanyProfile;
      const pId = docSnap.id;
      if (!profile.companyName) continue;

      const key = getUniqueClientKey(profile.clientType || 'PT', profile.companyName);
      const keyDocRef = doc(db, 'client_unique_keys', key);
      const keySnap = await getDoc(keyDocRef);

      if (keySnap.exists()) {
        existingCount++;
      } else {
        if (!isDryRun) {
          await setDoc(keyDocRef, {
            clientId: pId,
            clientType: profile.clientType || 'PT',
            normalizedName: normalizeCompanyName(profile.companyName),
            companyName: profile.companyName,
            createdAt: profile.createdAt || new Date().toISOString()
          });
        }
        backfillCount++;
      }
    }

    logger(`[Backfill] Selesai. Pengisian berhasil untuk ${backfillCount} dokumen${isDryRun ? ' (Dry Run)' : ''}. ${existingCount} dokumen sudah memiliki kunci.`);
  }
}
