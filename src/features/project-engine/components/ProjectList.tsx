import React, { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { PageContainer } from '../../../components/ui/PageLayout';
import { MobileHeader, MobileEmptyState } from '../../../components/ui/MobileHeader';
import { Project, ClientSnapshot } from '../../../domain/project/Project';
import { StatusEngine } from '../../../domain/project/ProjectStatus';
import { ProjectService, isProjectCompletedStatus } from '../../../services/ProjectService';
import { UserProfile, CompanyProfile } from '../../../../types';
import { Workflow } from '../../../domain/project/Workflow';
import { WorkflowService } from '../../../services/WorkflowService';
import { CompanyService } from '../../../services/CompanyService';
import { getApiUrl, getAuthHeaders } from '../../../lib/api';
import { Plus, Search, Filter, Briefcase, Calendar, ExternalLink, Loader2, ArrowRight, Trash2, AlertCircle, CheckSquare, Layers3, Clock3, CircleCheck, CircleX, KanbanSquare, RotateCcw, Eye, CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { AppLoader } from '../../../components/ui/AppLoader';
import { SearchableClientSelect } from '../../../components/common/SearchableClientSelect';
import { ProjectCategory, PROJECT_TYPES, MEETING_SUBJECTS, RUPS_LB_AGENDAS } from '../../../constants/appConstants';
import {
  ProjectActivityFeed,
  AddActivityModal,
  ActivityTimelineModal,
  ProjectTasksModal
} from './ProjectActivityComponents';
import { ProjectHorizontalCard } from './ProjectHorizontalCard';

const formatCompanyNameWithType = (name: string, clientType?: string) => {
  if (!name) return '';
  if (!clientType) return name;

  const typeMap: Record<string, string> = {
    PT: 'PT',
    CV: 'CV',
    YAYASAN: 'Yayasan',
    PERKUMPULAN: 'Perkumpulan',
    PERSEKUTUAN_FIRMA: 'Firma',
    PERSEKUTUAN_PERDATA: 'Persekutuan Perdata',
    KOPERASI: 'Koperasi',
    PMA: 'PMA',
    PERORANGAN: 'Perorangan',
  };

  const prefix = typeMap[clientType];
  if (!prefix) return name;

  const trimmedName = name.trim();
  const lowerName = trimmedName.toLowerCase();
  const lowerPrefix = prefix.toLowerCase();

  if (
    lowerName.startsWith(lowerPrefix + ' ') ||
    lowerName.startsWith(lowerPrefix + '.') ||
    lowerName === lowerPrefix
  ) {
    return trimmedName;
  }

  return `${prefix} ${trimmedName}`;
};

const WhatsAppIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.347-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.885-9.885 9.885m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
  </svg>
);

interface ProjectListProps {
  onSelectProject: (projectId: string) => void;
  currentUser: UserProfile | null;
}

export default function ProjectList({ onSelectProject, currentUser }: ProjectListProps) {
  // Single Source of Truth Realtime Projects State
  const [allProjects, setAllProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [staffList, setStaffList] = useState<{ uid: string; name: string }[]>([]);

  const [profiles, setProfiles] = useState<CompanyProfile[]>([]);
  const [modalProfiles, setModalProfiles] = useState<CompanyProfile[]>([]);
  const [clientPicNames, setClientPicNames] = useState<Record<string, string>>({});
  const [workflows, setWorkflows] = useState<Workflow[]>(() => WorkflowService.getStaticWorkflows());

  // Filter States
  const [activeTab, setActiveTab] = useState<'aktif' | 'minuta' | 'selesai' | 'batal' | 'semua'>('aktif');
  const [filterPic, setFilterPic] = useState('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [statFilter, setStatFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterClient, setFilterClient] = useState('');
  const [filterJobType, setFilterJobType] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [projectView, setProjectView] = useState<'table' | 'kanban'>('table');

  // Pagination States (20 items per page limit)
  const PAGE_SIZE = 20;
  const [currentPage, setCurrentPage] = useState(1);

  // Activity / Tasks Modal States
  const [selectedProjectForModal, setSelectedProjectForModal] = useState<Project | null>(null);
  const [isAddActivityOpen, setIsAddActivityOpen] = useState(false);
  const [isTimelineOpen, setIsTimelineOpen] = useState(false);
  const [isTasksOpen, setIsTasksOpen] = useState(false);

  const handleOpenAddActivity = (project: Project) => {
    setSelectedProjectForModal(project);
    setIsAddActivityOpen(true);
  };

  const handleOpenTimeline = (project: Project) => {
    setSelectedProjectForModal(project);
    setIsTimelineOpen(true);
  };

  const handleOpenTasks = (project: Project) => {
    setSelectedProjectForModal(project);
    setIsTasksOpen(true);
  };

  const updateLocalProjectState = (updatedProj: Project) => {
    setAllProjects(prev => prev.map(p => p.projectId === updatedProj.projectId ? updatedProj : p));
    if (selectedProjectForModal?.projectId === updatedProj.projectId) {
      setSelectedProjectForModal(updatedProj);
    }
  };

  const handleSubmitActivityComment = async (message: string, mentions: string[]) => {
    if (!selectedProjectForModal) return;
    const userName = currentUser?.name || currentUser?.email?.split('@')[0] || 'Staff Notaris';
    const userId = currentUser?.uid || 'user-1';

    const newAct = await ProjectService.addProjectActivity(selectedProjectForModal.projectId, {
      type: 'comment',
      message,
      userId,
      userName,
      mentions
    });

    const currentActs = selectedProjectForModal.activities || [];
    const updatedActivities = [newAct, ...currentActs];
    const updatedCount = (selectedProjectForModal.activitiesCount || currentActs.length) + 1;

    const updatedProject: Project = {
      ...selectedProjectForModal,
      activities: updatedActivities,
      activitiesCount: updatedCount
    };

    updateLocalProjectState(updatedProject);
  };

  const handleSubmitActivityTask = async (taskData: { title: string; assignedTo: string; assignedToName: string; deadline: string; description: string }) => {
    if (!selectedProjectForModal) return;
    const userName = currentUser?.name || currentUser?.email?.split('@')[0] || 'Staff Notaris';
    const userId = currentUser?.uid || 'user-1';

    const newTask = await ProjectService.addProjectTaskItem(selectedProjectForModal.projectId, {
      ...taskData,
      user: { uid: userId, name: userName }
    });

    const currentTasks = selectedProjectForModal.tasks || [];
    const updatedTasks = [newTask, ...currentTasks];
    const activeCount = updatedTasks.filter(t => t.status === 'open').length;

    const createdAct = {
      id: Math.random().toString(),
      projectId: selectedProjectForModal.projectId,
      type: 'task_created' as const,
      message: `Membuat tugas baru: "${newTask.title}"${newTask.assignedToName ? ` untuk ${newTask.assignedToName}` : ''}`,
      userId,
      userName,
      createdAt: new Date().toISOString()
    };

    const currentActs = selectedProjectForModal.activities || [];
    const updatedActivities = [createdAct, ...currentActs];
    const updatedCount = (selectedProjectForModal.activitiesCount || currentActs.length) + 1;

    const updatedProject: Project = {
      ...selectedProjectForModal,
      tasks: updatedTasks,
      activeTasksCount: activeCount,
      activities: updatedActivities,
      activitiesCount: updatedCount
    };

    updateLocalProjectState(updatedProject);
  };

  const handleSubmitActivityIssue = async (message: string) => {
    if (!selectedProjectForModal) return;
    const userName = currentUser?.name || currentUser?.email?.split('@')[0] || 'Staff Notaris';
    const userId = currentUser?.uid || 'user-1';

    const newAct = await ProjectService.addProjectActivity(selectedProjectForModal.projectId, {
      type: 'issue',
      message,
      userId,
      userName
    });

    const currentActs = selectedProjectForModal.activities || [];
    const updatedActivities = [newAct, ...currentActs];
    const updatedCount = (selectedProjectForModal.activitiesCount || currentActs.length) + 1;

    const updatedProject: Project = {
      ...selectedProjectForModal,
      activities: updatedActivities,
      activitiesCount: updatedCount
    };

    updateLocalProjectState(updatedProject);
  };

  const handleToggleTaskStatus = async (taskId: string, currentStatus: 'open' | 'completed') => {
    if (!selectedProjectForModal) return;
    const userName = currentUser?.name || currentUser?.email?.split('@')[0] || 'Staff Notaris';
    const userId = currentUser?.uid || 'user-1';

    const newStatus = await ProjectService.toggleProjectTaskItem(
      selectedProjectForModal.projectId,
      taskId,
      currentStatus,
      { uid: userId, name: userName }
    );

    const currentTasks = selectedProjectForModal.tasks || [];
    const updatedTasks = currentTasks.map(t => t.id === taskId ? { ...t, status: newStatus } : t);
    const activeCount = updatedTasks.filter(t => t.status === 'open').length;

    let updatedActivities = selectedProjectForModal.activities || [];
    let updatedCount = selectedProjectForModal.activitiesCount || updatedActivities.length;

    if (newStatus === 'completed') {
      const taskObj = currentTasks.find(t => t.id === taskId);
      const completeAct = {
        id: Math.random().toString(),
        projectId: selectedProjectForModal.projectId,
        type: 'task_completed' as const,
        message: `Menyelesaikan tugas: "${taskObj?.title || 'Tugas'}"`,
        userId,
        userName,
        createdAt: new Date().toISOString()
      };
      updatedActivities = [completeAct, ...updatedActivities];
      updatedCount += 1;
    }

    const updatedProject: Project = {
      ...selectedProjectForModal,
      tasks: updatedTasks,
      activeTasksCount: activeCount,
      activities: updatedActivities,
      activitiesCount: updatedCount
    };

    updateLocalProjectState(updatedProject);
  };

  // Form State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const location = useLocation();
  const directActionHandledRef = useRef<string | null>(null);

  useEffect(() => {
    const isDirectAction = (location.state as any)?.openCreateModal || location.search.includes('action=new') || location.search.includes('create=true');
    const actionKey = `${location.pathname}_${location.search}_${location.key}`;
    if (isDirectAction && directActionHandledRef.current !== actionKey) {
      directActionHandledRef.current = actionKey;
      setIsModalOpen(true);
    }
  }, [location]);

  const [newProjectData, setNewProjectData] = useState({
    clientId: '',
    projectCategory: '' as ProjectCategory | '',
    projectType: '',
    meetingSubject: '',
    changeAgendas: [] as string[],
    customAgendaText: '',
    projectDate: new Date().toISOString().substring(0, 10),
    assignedTo: '',
    status: '',
    comment: '',
    picTitle: '',
    picName: '',
    picPhone: ''
  });
  const [submitting, setSubmitting] = useState(false);

  // Search client directory handlers
  const searchTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);
  const modalProfilesRef = React.useRef<CompanyProfile[]>([]);
  const selectedClientIdRef = React.useRef<string>('');
  const clientCacheRef = React.useRef<Record<string, CompanyProfile[]>>({});

  // Sync refs with state
  useEffect(() => {
    modalProfilesRef.current = modalProfiles;
  }, [modalProfiles]);

  useEffect(() => {
    selectedClientIdRef.current = newProjectData.clientId;
  }, [newProjectData.clientId]);

  const findCachedProfile = (clientId: string): CompanyProfile | undefined => {
    // 1. Look in modalProfiles
    const modalMatch = modalProfiles.find(p => p.id === clientId);
    if (modalMatch) return modalMatch;

    // 2. Look in clientCacheRef values
    for (const cachedList of Object.values(clientCacheRef.current)) {
      const match = cachedList.find(p => p.id === clientId);
      if (match) return match;
    }

    return undefined;
  };

  const executeClientSearch = async (queryStr: string) => {
    const cacheKey = queryStr.toLowerCase().trim();
    if (clientCacheRef.current[cacheKey]) {
      const cached = clientCacheRef.current[cacheKey];
      const currentlySelected = modalProfilesRef.current.find(p => p.id === selectedClientIdRef.current);
      const merged = [...cached];
      if (currentlySelected && !cached.some(r => r.id === currentlySelected.id)) {
        merged.unshift(currentlySelected);
      }
      setModalProfiles(merged);
      return;
    }

    try {
      const headers = await getAuthHeaders();
      let url = getApiUrl('/api/clients?limit=15');
      if (cacheKey) {
        url = getApiUrl(`/api/clients/search?q=${encodeURIComponent(queryStr)}&limit=15`);
      }

      const response = await fetch(url, { headers });
      if (!response.ok) {
        throw new Error(`D1 API returned status ${response.status}`);
      }
      const data = await response.json() as any;
      const results = data.clients || [];

      const mapped = results.map((d: any) => ({
        id: d.id,
        companyName: d.companyName,
        clientType: d.clientType,
        companyType: d.companyType || d.clientType || 'PT_LOKAL',
        domicile: d.domicile,
        establishmentDeedDate: d.establishmentDeedDate,
        updatedAt: d.updatedAt,
        isArchived: d.isArchived,
        npwp: d.npwp,
        kbliItems: (d.kbliItems || []).map((k: any) => ({
          id: k.code || k.id || Math.random().toString(),
          code: k.code || '',
          name: k.name || '',
          description: k.description || '',
          categoryLetter: k.categoryLetter || '',
          categoryName: k.categoryName || ''
        }))
      } as CompanyProfile));

      // Save to cache
      clientCacheRef.current[cacheKey] = mapped;

      // Preserve currently selected client to avoid layout/selection glitch
      const currentlySelected = modalProfilesRef.current.find(p => p.id === selectedClientIdRef.current);
      const merged = [...mapped];
      if (currentlySelected && !mapped.some(r => r.id === currentlySelected.id)) {
        merged.unshift(currentlySelected);
      }

      setModalProfiles(merged);
    } catch (e) {
      console.warn("[ProjectList] D1 client search error:", e);
    }
  };

  const handleSearchClients = React.useCallback((queryStr: string) => {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }

    const trimmedQuery = queryStr.trim();

    if (!trimmedQuery) {
      executeClientSearch("");
      return;
    }

    searchTimeoutRef.current = setTimeout(() => {
      executeClientSearch(trimmedQuery);
    }, 300);
  }, []);

  const selectedClient = modalProfiles.find((c) => c.id === newProjectData.clientId);
  const clientTypeRaw = selectedClient?.clientType;

  const getClientTypeGroup = (clientType?: string): 'PT' | 'CV' | 'FIRMA' | 'YAYASAN' | 'PERKUMPULAN' | 'PERSONAL' => {
    if (!clientType) return 'PERSONAL';
    const type = clientType.toUpperCase();
    if (type === 'PT' || type === 'PMA') return 'PT';
    if (type === 'CV') return 'CV';
    if (type === 'PERSEKUTUAN_FIRMA' || type === 'PERSEKUTUAN_PERDATA' || type === 'FIRMA') return 'FIRMA';
    if (type === 'YAYASAN') return 'YAYASAN';
    if (type === 'PERKUMPULAN') return 'PERKUMPULAN';
    return 'PERSONAL';
  };

  const clientTypeGroup = getClientTypeGroup(clientTypeRaw);

  const getAvailableProjectTypes = (): string[] => {
    const category = newProjectData.projectCategory;
    if (!category) return [];

    if (category === 'BODY_LEGAL') {
      const commonServices = ['Input NIB', 'Perbaikan Data AHU', 'Buka Blokir'];
      if (clientTypeGroup === 'PT') {
        return ['Pendirian PT', 'RUPS T', 'RUPS LB', ...commonServices];
      }
      if (clientTypeGroup === 'CV') {
        return ['Pendirian CV', 'Perubahan CV', 'Pembubaran CV', ...commonServices];
      }
      if (clientTypeGroup === 'FIRMA') {
        return ['Pendirian Firma', 'Perubahan Firma', 'Pembubaran Firma', ...commonServices];
      }
      if (clientTypeGroup === 'YAYASAN') {
        return ['Pendirian Yayasan', 'Perubahan Yayasan', 'Pembubaran Yayasan', 'Rapat Pembina', 'Rapat Pengurus', 'Rapat Pengawas', ...commonServices];
      }
      if (clientTypeGroup === 'PERKUMPULAN') {
        return ['Pendirian Perkumpulan', 'Perubahan Perkumpulan', 'Pembubaran Perkumpulan', 'Rapat Anggota', 'Rapat Pengurus', ...commonServices];
      }
      if (clientTypeGroup === 'PERSONAL') {
        return ['Pendirian PT Perorangan', ...commonServices];
      }
      return ['Pendirian PT', 'RUPS T', 'RUPS LB', ...commonServices];
    }

    if (category === 'PPAT') {
      return PROJECT_TYPES[ProjectCategory.PPAT] || [
        'Akta Jual Beli (AJB)',
        'Akta Hibah',
        'Akta Tukar Menukar',
        'Akta Pembagian Hak Bersama (APHB)',
        'Akta Pemberian Hak Tanggungan (APHT)',
        'Akta Surat Kuasa Memasang Hak Tanggungan (SKMHT)',
        'Akta Pemasukan Ke Dalam Perusahaan (Inbreng)',
        'Akta Pemberian HGB / Hak Pakai atas Tanah Hak Milik',
        'Akta Pelepasan Hak Atas Tanah',
        'Akta Kustom',
        'Lainnya'
      ];
    }

    if (category === 'AGREEMENT') {
      return [
        'Perjanjian Sewa Menyewa',
        'Perjanjian Kerja Sama',
        'PPJB',
        'Perjanjian Utang Piutang',
        'Akta Hibah',
        'Pengalihan Merek',
        'Lisensi Merek',
        'Waralaba',
        'Pinjam Pakai',
        'Akta Kustom',
        'Lainnya'
      ];
    }

    if (category === 'GENERAL_DEED') {
      return [
        'Akta Kuasa',
        'Akta Pernyataan',
        'Akta Pengakuan Utang',
        'Akta Kustom',
        'Lainnya'
      ];
    }

    if (category === 'LEGALIZATION') {
      return ['Legalisasi', 'Waarmerking'];
    }

    return [];
  };

  const normalizeProjects = (rawProjects: Project[]) => {
    return rawProjects.map((proj) => {
      if (proj.projectCategory === 'BODY_LEGAL') {
        if (proj.projectType === 'Pendirian CV' && proj.jobType !== 'pendirian_cv') {
          return { ...proj, jobType: 'pendirian_cv' };
        }
        if (proj.projectType === 'Perubahan CV' && proj.jobType !== 'perubahan_cv') {
          return { ...proj, jobType: 'perubahan_cv' };
        }
        if (proj.projectType === 'Pembubaran CV' && proj.jobType !== 'pembubaran_cv') {
          return { ...proj, jobType: 'pembubaran_cv' };
        }
      }
      if (
        proj.projectCategory === 'PPAT' ||
        proj.jobType === 'akta_ppat' ||
        proj.jobType === 'ppat'
      ) {
        if (
          proj.projectType === 'Akta Jual Beli (AJB)' ||
          proj.projectType === 'AJB' ||
          (proj.title && proj.title.toUpperCase().includes('AJB')) ||
          (proj.projectType && (proj.projectType.includes('AJB') || proj.projectType.toLowerCase().includes('jual beli')))
        ) {
          return { ...proj, jobType: 'ajb' };
        }
      }
      return proj;
    });
  };

  useEffect(() => {
    if (!currentUser?.uid) return;

    setLoading(true);
    setError(null);

    // D1 memberi daftar awal dengan cepat. Firestore tetap menjadi sumber
    // pembaruan agar status di daftar mengikuti perubahan dari halaman detail.
    let cancelled = false;
    let receivedFirestoreSnapshot = false;
    const unsubscribeProjects = ProjectService.listenToOfficeProjects(
      (projects) => {
        receivedFirestoreSnapshot = true;
        setAllProjects(normalizeProjects(projects));
        setLoading(false);
      },
      (err) => {
        console.error('[ProjectList] Realtime error:', err);
        setError('Gagal memuat daftar proyek secara realtime. Silakan periksa koneksi internet Anda.');
        setLoading(false);
      },
      false
    );
    ProjectService.fetchActiveProjectsFromD1().then((fromD1) => {
      if (cancelled || receivedFirestoreSnapshot) return;
      if (fromD1) {
        setAllProjects(normalizeProjects(fromD1 as any));
        setLoading(false);
      }
    });

    const unsubscribeUsers = ProjectService.listenToUserProfiles(
      (profiles) => {
        setStaffList(profiles);
      },
      (err) => {
        console.warn('[ProjectList] Error loading user profiles:', err);
      }
    );

    return () => {
      cancelled = true;
      unsubscribeProjects();
      unsubscribeUsers();
    };
  }, [currentUser?.uid]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, searchTerm, filterClient, filterJobType, filterStatus]);

  // Arsip minuta/selesai dimuat sekali dari Firestore hanya saat tab dibuka.
  const archiveLoadedRef = useRef(false);
  useEffect(() => {
    if (activeTab === 'aktif' || archiveLoadedRef.current) return; // arsip/minuta/selesai/batal/semua dimuat sekali
    archiveLoadedRef.current = true;
    const unsub = ProjectService.listenToOfficeProjects(
      (projects) => {
        setAllProjects((prev) => {
          const ids = new Set(prev.map((p: any) => p.projectId));
          const extra = normalizeProjects(projects).filter((p: any) => !ids.has(p.projectId));
          return [...prev, ...extra];
        });
      },
      (err) => console.warn('[ProjectList] Arsip gagal dimuat:', err),
      false
    );
    return () => unsub();
  }, [activeTab]);

  const getWorkflowJobType = (category: string, type: string): string => {
    // Legacy support
    if (category === 'MEETING') {
      if (type === 'RUPS LB' || type === 'RUPS-LB' || type === 'PKPS RUPS-LB') {
        return 'rups_lb';
      }
      if (type === 'RUPS T' || type === 'RUPST' || type === 'PKPS RUPST') {
        return 'rups_t';
      }
      return 'rups_lb';
    }

    if (category === 'BODY_LEGAL') {
      if (type === 'Input NIB' || type === 'input_nib') {
        return 'input_nib';
      }
      if (type === 'Perbaikan Data AHU' || type === 'perbaikan_data_ahu') {
        return 'perbaikan_data_ahu';
      }
      if (type === 'Buka Blokir' || type === 'buka_blokir') {
        return 'buka_blokir';
      }
      if (type === 'Pendirian PT') {
        return 'pendirian_pt';
      }
      if (type === 'Pendirian PT Perorangan') {
        return 'pendirian_pt';
      }
      if (type === 'Pendirian CV') {
        return 'pendirian_cv';
      }
      if (type === 'Perubahan CV') {
        return 'perubahan_cv';
      }
      if (type === 'Pembubaran CV') {
        return 'pembubaran_cv';
      }
      if (type.startsWith('Pendirian')) {
        return 'pendirian_pt';
      }
      if (type === 'RUPS LB' || type === 'RUPS-LB' || type === 'PKPS RUPS-LB') {
        return 'rups_lb';
      }
      if (type === 'RUPS T' || type === 'RUPST' || type === 'PKPS RUPST') {
        return 'rups_t';
      }
      if (type.startsWith('Rapat ')) {
        return 'rups_t';
      }
      return 'rups_lb'; // default change workflow (amendment)
    }

    if (category === 'PPAT') {
      if (
        type === 'Akta Jual Beli (AJB)' ||
        type === 'AJB' ||
        type.toLowerCase().includes('jual beli') ||
        type.toLowerCase().includes('ajb')
      ) {
        return 'ajb';
      }
      return 'akta_ppat';
    }

    if (category === 'AGREEMENT' && type === 'Perjanjian Sewa Menyewa') {
      return 'sewa_menyewa';
    }

    return 'rups_t'; // default simple workflow for agreements, legalizations, etc.
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const { clientId, projectCategory, projectType, meetingSubject, projectDate, assignedTo, status, comment } = newProjectData;

    if (!clientId || !projectCategory || !projectType) {
      alert('Klien, Kategori Pekerjaan, dan Jenis Pekerjaan wajib diisi.');
      return;
    }

    const jobType = getWorkflowJobType(projectCategory, projectType);

    // Get selected workflow to find steps
    const selectedWorkflow = workflows.find((w) => w.id === jobType) || WorkflowService.getStaticWorkflow(jobType, projectType);
    if (!selectedWorkflow || !selectedWorkflow.steps || selectedWorkflow.steps.length === 0) {
      alert('Pencocokan alur kerja tidak ditemukan atau alur kerja kosong.');
      return;
    }

    setSubmitting(true);
    let fullProfile: CompanyProfile | null = null;
    try {
      fullProfile = await CompanyService.getCompanyProfile(clientId);
    } catch (e) {
      console.warn("[ProjectList] Failed to fetch full company profile:", e);
    }

    if (!fullProfile) {
      alert('Gagal mengambil detail profil klien untuk inisialisasi.');
      setSubmitting(false);
      return;
    }

    const clientName = fullProfile.companyName || '';
    const formattedClientName = formatCompanyNameWithType(clientName, fullProfile.clientType);
    const title = `${projectType} — ${formattedClientName}`;

    const mapCompanyProfileToSnapshot = (profile: CompanyProfile): ClientSnapshot => {
      return {
        id: profile.id,
        companyName: profile.companyName || '',
        companyType: profile.companyType || 'PT',
        fullAddress: profile.fullAddress || '',
        province: profile.newAddress?.province || profile.oldAddress?.province || '',
        city: profile.newAddress?.city || profile.oldAddress?.city || '',
        domicile: profile.domicile || profile.oldDomicile || profile.newAddress?.city || profile.oldAddress?.city || '',
        oldDomicile: profile.domicile || profile.oldDomicile || profile.newAddress?.city || profile.oldAddress?.city || '',
        npwp: profile.npwp || '',
        kbliItems: (profile.kbliItems || []).map(k => ({
          id: k.id || Math.random().toString(36).substring(7),
          code: k.code || (k as any).kode || '',
          name: k.name || (k as any).judul || '',
          description: k.description || (k as any).uraian || '',
          categoryLetter: k.categoryLetter || '',
          categoryName: k.categoryName || '',
          uraian: (k as any).uraian || k.description || ''
        })),
        authorizedCapital: profile.targetCapitalBase || profile.originalCapitalBase || 0,
        paidUpCapital: profile.targetCapitalPaid || profile.originalCapitalPaid || 0,
        originalCapitalBase: profile.originalCapitalBase || profile.targetCapitalBase || 0,
        originalCapitalPaid: profile.originalCapitalPaid || profile.targetCapitalPaid || 0,
        originalSharePrice: profile.originalSharePrice || 0,
        originalAuthorizedShares: profile.originalAuthorizedShares || 0,
        originalTotalShares: profile.originalTotalShares || 0,
        shareholders: (profile.shareholders || []).map(s => ({
          id: s.id,
          salutation: s.salutation || 'Tuan',
          name: s.name || '',
          birthCity: s.birthCity || '',
          birthDate: s.birthDate || '',
          nationalityType: s.nationalityType || 'WNI',
          nationality: s.nationality || 'WNI',
          occupation: s.occupation || '',
          sharesOwned: s.sharesOwned || 0,
          position: s.managementPosition || (s as any).position || '',
          managementPosition: s.managementPosition || (s as any).position || '',
          isManagement: s.isManagement ?? !!(s.managementPosition || (s as any).position),
          nik: s.nik || '',
          npwp: s.npwp || '',
          passportNumber: s.passportNumber || '',
          kitasNumber: s.kitasNumber || '',
          shareholderType: s.shareholderType || 'PERORANGAN',
          address: s.address ? {
            rt: s.address.rt || '',
            rw: s.address.rw || '',
            kelurahan: s.address.kelurahan || '',
            kecamatan: s.address.kecamatan || '',
            city: s.address.city || '',
            province: s.address.province || '',
            postalCode: s.address.postalCode || '',
            fullAddress: s.address.fullAddress || (typeof s.address === 'string' ? s.address : '')
          } : undefined
        })),
        managementItems: (profile.oldManagementItems || profile.newManagementItems || (profile as any).managementItems || []).map(m => ({
          id: m.id,
          salutation: (m as any).salutation || '',
          name: m.name || '',
          birthCity: (m as any).birthCity || '',
          birthDate: (m as any).birthDate || '',
          nationalityType: (m as any).nationalityType || '',
          nationality: (m as any).nationality || '',
          occupation: (m as any).occupation || '',
          position: m.position || '',
          nik: m.nik || '',
          npwp: (m as any).npwp || '',
          passportNumber: (m as any).passportNumber || '',
          kitasNumber: (m as any).kitasNumber || '',
          address: (m as any).address ? {
            rt: (m as any).address.rt || '',
            rw: (m as any).address.rw || '',
            kelurahan: (m as any).address.kelurahan || '',
            kecamatan: (m as any).address.kecamatan || '',
            city: (m as any).address.city || '',
            province: (m as any).address.province || '',
            postalCode: (m as any).address.postalCode || '',
            fullAddress: (m as any).address.fullAddress || (typeof (m as any).address === 'string' ? (m as any).address : '')
          } : undefined
        })),
        oldManagementItems: (profile.oldManagementItems || profile.newManagementItems || (profile as any).managementItems || []),
        newManagementItems: profile.newManagementItems || [],
        establishmentDeedNumber: profile.establishmentDeedNumber || '',
        establishmentDeedDate: profile.establishmentDeedDate || '',
        establishmentNotary: profile.establishmentNotary || '',
        establishmentNotaryTitle: profile.establishmentNotaryTitle || '',
        establishmentNotaryDomicile: profile.establishmentNotaryDomicile || '',
        establishmentSkNumber: profile.establishmentSkNumber || '',
        establishmentSkDate: profile.establishmentSkDate || '',
        latestAmendmentDeedNumber: profile.latestAmendmentDeedNumber || '',
        latestAmendmentDeedDate: profile.latestAmendmentDeedDate || '',
        latestAmendmentNotary: profile.latestAmendmentNotary || '',
        amendmentDeeds: profile.amendmentDeeds || [],
        picName: newProjectData.picName?.trim() || profile.picName || (profile as any).pic || '',
        picPhone: newProjectData.picPhone?.trim() || profile.picPhone || profile.phoneNumber || '',
        phoneNumber: newProjectData.picPhone?.trim() || profile.phoneNumber || profile.picPhone || ''
      };
    };

    const initialSnapshot = mapCompanyProfileToSnapshot(fullProfile);

    setSubmitting(true);
    try {
      const startingStep = status || selectedWorkflow.steps[0];
      const customDate = projectDate ? new Date(projectDate) : new Date();
      const finalComment = comment.trim() || `Proyek '${title}' telah berhasil diinisialisasi.`;

      const picTitleVal = newProjectData.picTitle || fullProfile.picTitle || '';
      const picNameVal = newProjectData.picName?.trim() || fullProfile.picName || (fullProfile as any).pic || '';
      const picPhoneVal = newProjectData.picPhone?.trim() || fullProfile.picPhone || fullProfile.phoneNumber || '';

      const isRupsLb = 
        jobType === 'rups_lb' ||
        projectType === 'RUPS LB' ||
        projectType === 'RUPS-LB' ||
        projectType === 'PKPS RUPS-LB';

      // Format selected agendas
      const finalChangeAgendas: string[] = [];
      if (isRupsLb && newProjectData.changeAgendas.length > 0) {
        newProjectData.changeAgendas.forEach(aId => {
          if (aId === 'lainnya') {
            if (newProjectData.customAgendaText.trim()) {
              finalChangeAgendas.push(`Lainnya: ${newProjectData.customAgendaText.trim()}`);
            } else {
              finalChangeAgendas.push('Agenda Perubahan Lainnya');
            }
          } else {
            const matched = RUPS_LB_AGENDAS.find(a => a.id === aId);
            finalChangeAgendas.push(matched ? matched.label : aId);
          }
        });
      }

      const projectPayload: any = {
        clientId,
        jobType,
        title: title.trim(),
        status: startingStep,
        currentStep: startingStep,
        assignedTo: assignedTo.trim() || 'Unassigned',
        picTitle: picTitleVal,
        picName: picNameVal,
        picPhone: picPhoneVal,
        clientPic: picNameVal,
        clientContact: picPhoneVal,
        metadata: {
          changeAgendas: finalChangeAgendas,
          agendas: finalChangeAgendas
        },
        changeAgendas: finalChangeAgendas,
        projectCategory,
        projectType,
        projectDate,
        createdAt: customDate,
        updatedAt: customDate,
        lastTransitionComment: finalComment,
        clientSnapshot: initialSnapshot,
        ...(jobType === 'rups_lb' 
          ? { changeSnapshot: initialSnapshot ? { before: initialSnapshot, after: initialSnapshot } : undefined }
          : {}
        )
      };

      if (isRupsLb) {
        projectPayload.meetingSubject = meetingSubject || finalChangeAgendas.join(', ') || 'Perubahan Data Perseroan';
      } else if (projectCategory === 'MEETING' && meetingSubject) {
        projectPayload.meetingSubject = meetingSubject;
      }

      if (
        projectCategory === 'PPAT' ||
        jobType === 'akta_ppat' ||
        jobType === 'ppat' ||
        jobType === 'ajb' ||
        jobType === 'akta_ajb'
      ) {
        const isCorporate = fullProfile.clientType !== 'PERORANGAN';
        const repItem = (fullProfile.newManagementItems && fullProfile.newManagementItems.length > 0)
          ? fullProfile.newManagementItems[0]
          : (fullProfile.oldManagementItems && fullProfile.oldManagementItems.length > 0
            ? fullProfile.oldManagementItems[0]
            : null);
        const initialParty = {
          id: 'party_1_' + Math.random().toString(36).substring(7),
          name: fullProfile.companyName || '',
          isLegalEntity: isCorporate,
          companyName: isCorporate ? fullProfile.companyName : undefined,
          companyAddress: isCorporate ? (fullProfile.fullAddress || '') : undefined,
          companyNib: isCorporate ? (fullProfile.npwp || '') : undefined,
          companyNpwp: isCorporate ? (fullProfile.npwp || '') : undefined,
          address: fullProfile.fullAddress || '',
          phone: fullProfile.phoneNumber || '',
          rt: (fullProfile.newAddress as any)?.rt || (fullProfile.oldAddress as any)?.rt || '',
          rw: (fullProfile.newAddress as any)?.rw || (fullProfile.oldAddress as any)?.rw || '',
          village: (fullProfile.newAddress as any)?.kelurahan || (fullProfile.oldAddress as any)?.kelurahan || '',
          district: (fullProfile.newAddress as any)?.kecamatan || (fullProfile.oldAddress as any)?.kecamatan || '',
          city: fullProfile.domicile || (fullProfile.newAddress as any)?.city || (fullProfile.oldAddress as any)?.city || 'Bandung Barat',
          representativeName: isCorporate && repItem ? repItem.name : '',
          representativeTitle: isCorporate && repItem ? (repItem.position || 'Direktur') : ''
        };

        projectPayload.ppatData = {
          transactionType: projectType || 'Akta Jual Beli (AJB)',
          firstParties: [initialParty],
          secondParties: [],
          object: {
            nop: '',
            spptName: '',
            location: '',
            rt: '',
            rw: '',
            village: '',
            district: '',
            city: 'Bandung Barat',
            documentType: 'SHM',
            certificateNumber: '',
            landArea: 0,
            buildingArea: 0,
            njop: 0,
            transactionDate: projectDate || new Date().toISOString().split('T')[0],
            transactionValue: 0
          }
        };
      }

      await ProjectService.createProject(projectPayload);

      // Sinkronisasi info PIC ke data master klien jika diisi/diubah
      if (clientId && (newProjectData.picName?.trim() || newProjectData.picPhone?.trim() || newProjectData.picTitle)) {
        CompanyService.updateCompany(clientId, {
          picTitle: picTitleVal,
          picName: newProjectData.picName?.trim() || fullProfile.picName || '',
          picPhone: newProjectData.picPhone?.trim() || fullProfile.picPhone || fullProfile.phoneNumber || '',
          phoneNumber: newProjectData.picPhone?.trim() || fullProfile.phoneNumber || fullProfile.picPhone || ''
        }).catch(err => console.warn('[ProjectList] Gagal sinkronisasi PIC ke master client:', err));
      }

      // Invalidate cache if any
      ProjectService.clearCache();
      
      setIsModalOpen(false);
      setNewProjectData({
        clientId: '',
        projectCategory: '' as ProjectCategory | '',
        projectType: '',
        meetingSubject: '',
        changeAgendas: [],
        customAgendaText: '',
        projectDate: new Date().toISOString().substring(0, 10),
        assignedTo: '',
        status: '',
        comment: '',
        picTitle: '',
        picName: '',
        picPhone: ''
      });
    } catch (err) {
      console.error(err);
      alert('Gagal membuat proyek baru.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteProject = async (e: React.MouseEvent, projectId: string, title: string) => {
    e.stopPropagation();
    if (currentUser?.role !== 'Super Admin') return;

    if (!window.confirm(`Apakah Anda yakin ingin menghapus proyek "${title}"? Seluruh data terkait (timeline, tugas, dokumen) akan dihapus secara permanen, dan folder Google Drive proyek ini akan dipindahkan ke Trash.`)) {
      return;
    }

    try {
      await ProjectService.deleteProject(projectId);
      setAllProjects(prev => prev.filter(p => p.projectId !== projectId));
      alert('Proyek berhasil dihapus.');
    } catch (err) {
      console.error(err);
      alert('Gagal menghapus proyek.');
    }
  };

  // Filter logic
  const isProjectCompleted = (status: string) => {
    return isProjectCompletedStatus(status);
  };

  const isProjectCancelled = (status: string) => /batal|cancelled|canceled|cancel/i.test(status || '');

  const activeProjects = React.useMemo(() => {
    return allProjects.filter((p) => !isProjectCompleted(p.status) && !isProjectCancelled(p.status));
  }, [allProjects]);

  const cancelledProjects = React.useMemo(() => {
    return allProjects.filter((p) => isProjectCancelled(p.status));
  }, [allProjects]);

  const minutaProjects = React.useMemo(() => {
    return allProjects.filter((p) => isProjectCompleted(p.status) && (!p.metadata?.minutaCheckedAll || p.metadata?.minutaCheckedAll === false));
  }, [allProjects]);

  const completedProjects = React.useMemo(() => {
    return allProjects.filter((p) => isProjectCompleted(p.status) && p.metadata?.minutaCheckedAll === true);
  }, [allProjects]);

  const getProjectStatusDisplay = (project: Project) => {
    const isCompleted = isProjectCompleted(project.status);
    if (isCompleted) {
      if (project.metadata?.minutaCheckedAll === false || !project.metadata?.minutaCheckedAll) {
        return 'Progres Minuta';
      }
    }
    return project.status;
  };

  const getProjectTime = (val: any) => {
    if (!val) return 0;
    if (typeof val === 'object' && val.seconds !== undefined) {
      return val.seconds * 1000 + Math.floor(val.nanoseconds / 1000000);
    }
    if (val instanceof Date) {
      return val.getTime();
    }
    if (typeof val.toDate === 'function') {
      return val.toDate().getTime();
    }
    const parsed = Date.parse(val);
    return isNaN(parsed) ? 0 : parsed;
  };

  const getClientName = (clientId: string, project?: Project) => {
    if (project?.clientSnapshot?.companyName) {
      return formatCompanyNameWithType(project.clientSnapshot.companyName, project.clientSnapshot.companyType);
    }
    const profile = findCachedProfile(clientId);
    if (profile) {
      return formatCompanyNameWithType(profile.companyName, profile.clientType);
    }
    if (project?.title) {
      let clean = project.title;
      if (clean.includes(' — ')) {
        clean = clean.split(' — ').slice(1).join(' — ').trim();
      } else if (clean.includes(' - ')) {
        clean = clean.split(' - ').slice(1).join(' - ').trim();
      }
      if (clean) return clean;
    }
    return 'Klien Tidak Diketahui';
  };

  const currentTabProjects = activeTab === 'aktif'
    ? activeProjects
    : activeTab === 'minuta'
    ? minutaProjects
    : activeTab === 'selesai'
    ? completedProjects
    : activeTab === 'batal'
    ? cancelledProjects
    : allProjects;

  // Statistik dari data yang sudah termuat (tanpa baca database tambahan)
  const projectDeadline = (p: Project) => getProjectTime((p.metadata as any)?.deadline || (p.metadata as any)?.dueDate || (p as any).deadline);
  const nowTs = Date.now();
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const isWaiting = (p: Project) => /menunggu|review|approval|waiting/i.test(`${p.status} ${p.currentStep || ''}`);
  const isWorking = (p: Project) => !isProjectCompleted(p.status) && !isWaiting(p);
  const isLate = (p: Project) => !isProjectCompleted(p.status) && projectDeadline(p) > 0 && projectDeadline(p) < nowTs;
  const statCards = [
    { key: 'aktif', label: 'Proyek Aktif', value: activeProjects.length, tab: 'aktif' as const, icon: Briefcase, tone: 'blue' },
    { key: 'dikerjakan', label: 'Dalam Proses', value: activeProjects.filter(isWorking).length, tab: 'aktif' as const, icon: Layers3, tone: 'green' },
    { key: 'menunggu', label: 'Perlu Tindakan', value: activeProjects.filter(isWaiting).length, tab: 'aktif' as const, icon: Clock3, tone: 'amber' },
    { key: 'selesaiBulan', label: 'Selesai Bulan Ini', value: allProjects.filter((p) => isProjectCompleted(p.status) && Math.max(getProjectTime(p.updatedAt), getProjectTime(p.createdAt)) >= monthStart).length, tab: 'selesai' as const, icon: CircleCheck, tone: 'violet' },
  ];

  const oldestActiveProject = activeProjects.reduce<Project | null>((oldest, project) => {
    if (!oldest || getProjectTime(project.createdAt) < getProjectTime(oldest.createdAt)) return project;
    return oldest;
  }, null);
  const oldestProjectAge = oldestActiveProject
    ? Math.max(0, Math.floor((nowTs - getProjectTime(oldestActiveProject.createdAt)) / 86400000))
    : 0;

  const clientOptions = React.useMemo(() => {
    if (profiles.length > 0) return profiles;
    const map = new Map<string, CompanyProfile>();
    allProjects.forEach((p) => {
      if (p.clientId && !map.has(p.clientId)) {
        const name = p.clientSnapshot?.companyName || (p.title ? (p.title.includes(' — ') ? p.title.split(' — ').slice(1).join(' — ') : p.title) : '');
        map.set(p.clientId, {
          id: p.clientId,
          companyName: name,
          clientType: p.clientSnapshot?.companyType
        } as CompanyProfile);
      }
    });
    return Array.from(map.values());
  }, [profiles, allProjects]);

  const filteredProjects = React.useMemo(() => {
    return currentTabProjects.filter((project) => {
      const clientName = getClientName(project.clientId, project);
      const matchesSearch =
        !searchTerm ||
        project.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        clientName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        project.projectId.toLowerCase().includes(searchTerm.toLowerCase());

      const matchesClient = filterClient === '' || project.clientId === filterClient;
      const matchesJobType = filterJobType === '' || project.jobType === filterJobType;
      const matchesStatus = filterStatus === '' || (filterStatus.toLowerCase() === 'batal' ? isProjectCancelled(project.status) : project.status.toLowerCase() === filterStatus.toLowerCase());
      const picId = project.assignedToUid || project.assignedToUserId || project.assignedTo || '';
      const matchesPic = filterPic === '' || picId === filterPic;
      const projTime = Math.max(getProjectTime(project.updatedAt), getProjectTime(project.createdAt));
      const matchesDate = (!filterDateFrom || projTime >= new Date(filterDateFrom).getTime()) && (!filterDateTo || projTime <= new Date(filterDateTo).getTime() + 86399999);
      const matchesStat = statFilter === '' || statFilter === 'aktif' || (statFilter === 'menunggu' && isWaiting(project)) || (statFilter === 'dikerjakan' && isWorking(project)) || statFilter === 'umur' || statFilter === 'selesaiBulan';

      return matchesSearch && matchesClient && matchesJobType && matchesStatus && matchesPic && matchesDate && matchesStat;
    }).sort((a, b) => {
      const timeA = Math.max(getProjectTime(a.updatedAt), getProjectTime(a.createdAt));
      const timeB = Math.max(getProjectTime(b.updatedAt), getProjectTime(b.createdAt));
      return timeB - timeA;
    });
  }, [currentTabProjects, searchTerm, filterClient, filterJobType, filterStatus, filterPic, filterDateFrom, filterDateTo, statFilter, modalProfiles]);

  const totalPages = Math.ceil(filteredProjects.length / PAGE_SIZE) || 1;
  const hasMore = currentPage < totalPages;
  const paginatedProjects = filteredProjects.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const pagePicLookupKey = paginatedProjects
    .filter((project) => {
      const hasPicName = project.picName || project.clientSnapshot?.picName || project.metadata?.picName || project.clientPic;
      const hasPhone = project.picPhone || project.clientSnapshot?.picPhone || project.clientSnapshot?.phoneNumber || project.metadata?.picPhone || project.clientContact;
      return !hasPicName && hasPhone && (project.clientId || project.clientSnapshot?.id);
    })
    .map((project) => project.clientId || project.clientSnapshot?.id || '')
    .filter(Boolean)
    .filter((clientId, index, ids) => ids.indexOf(clientId) === index)
    .join('|');

  useEffect(() => {
    if (!pagePicLookupKey) return;
    let active = true;
    const clientIds = pagePicLookupKey.split('|');
    CompanyService.getCompanyProfilesByIds(clientIds).then((companyProfiles) => {
      if (!active) return;
      const resolvedNames: Record<string, string> = {};
      companyProfiles.forEach((profile, clientId) => {
        const name = String(profile.picName || (profile as any).pic || '').trim();
        if (name) resolvedNames[clientId] = name;
      });
      if (Object.keys(resolvedNames).length) {
        setClientPicNames((current) => ({ ...current, ...resolvedNames }));
      }
    }).catch((error) => {
      console.warn('[ProjectList] Could not resolve client PIC names:', error);
    });
    return () => { active = false; };
  }, [pagePicLookupKey]);
  const pageWindowStart = Math.max(1, Math.min(currentPage - 2, totalPages - 4));
  const visiblePageNumbers = Array.from({ length: Math.min(5, totalPages) }, (_, index) => pageWindowStart + index);

  const jobColor = (jobType: string) => {
    const map: Record<string, string> = {
      rups_lb: 'bg-purple-50 text-purple-700 border-purple-200',
      rups_t: 'bg-blue-50 text-blue-700 border-blue-200',
      rupst: 'bg-blue-50 text-blue-700 border-blue-200',
      pendirian_pt: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      pendirian_cv: 'bg-teal-50 text-teal-700 border-teal-200',
      perubahan_cv: 'bg-amber-50 text-amber-700 border-amber-200',
      ajb: 'bg-rose-50 text-rose-700 border-rose-200',
      ppat: 'bg-rose-50 text-rose-700 border-rose-200',
      akta_ajb: 'bg-rose-50 text-rose-700 border-rose-200',
      akta_ppat: 'bg-pink-50 text-pink-700 border-pink-200',
      pendirian: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      sewa_menyewa: 'bg-orange-50 text-orange-700 border-orange-200',
      sirkuler: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      sirkuler_rupslb: 'bg-violet-50 text-violet-700 border-violet-200',
      pembubaran_cv: 'bg-red-50 text-red-700 border-red-200',
    };
    return map[jobType] || 'bg-slate-50 text-slate-700 border-slate-200';
  };

  const getWorkflowName = (jobType: string) => {
    return workflows.find((w) => w.id === jobType)?.name || jobType;
  };

  const getCleanTitle = (title: string, clientId?: string) => {
    let clean = title;
    if (title.includes(' — ')) {
      clean = title.split(' — ').slice(1).join(' — ').trim();
    } else if (title.includes(' - ')) {
      clean = title.split(' - ').slice(1).join(' - ').trim();
    }

    if (clientId) {
      const profile = findCachedProfile(clientId);
      if (profile) {
        return formatCompanyNameWithType(clean, profile.clientType);
      }
    }
    return clean;
  };

  const getStatusColor = (status: string) => {
    const s = status.toLowerCase();
    if (s.includes('selesai') || s.includes('completed') || s.includes('archived')) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (s.includes('booking_nama')) return 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200';
    if (s.includes('draft') || s.includes('form_input')) return 'bg-slate-50 text-slate-700 border-slate-200';
    if (s.includes('batal') || s.includes('cancelled') || s.includes('ditolak') || s.includes('rejected')) return 'bg-red-50 text-red-700 border-red-200';
    if (s.includes('review') || s.includes('approval') || s.includes('proses')) return 'bg-amber-50 text-amber-700 border-amber-200';
    if (s.includes('signing') || s.includes('print')) return 'bg-blue-50 text-blue-700 border-blue-200';
    if (s.includes('ahu') || s.includes('nib') || s.includes('ahu_sk')) return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    return 'bg-slate-50 text-slate-700 border-slate-200';
  };

  const handleOpenCreateModal = async () => {
    setIsModalOpen(true);
  };

  return (
    <PageContainer>
      {/* MOBILE HEADER */}
      <MobileHeader
        title="Proyek Kerja"
        onOpenSidebar={() => {
          if (typeof window !== 'undefined') {
            const btn = document.querySelector('button[aria-label="Toggle sidebar"]') as HTMLButtonElement;
            if (btn) btn.click();
          }
        }}
        onAdd={handleOpenCreateModal}
        addTooltip="Buat Proyek Baru"
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari proyek, klien..."
        totalItems={filteredProjects.length}
        totalLabel="Proyek"
        customSummary={
          <div className="flex gap-1.5 pt-1">
            {(['aktif', 'minuta', 'selesai', 'batal', 'semua'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setActiveTab(tab);
                  setCurrentPage(1);
                }}
                className={`px-3 py-1 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                  activeTab === tab
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'bg-white/10 hover:bg-white/20 text-white/90'
                }`}
              >
                {tab === 'aktif' && 'Proyek Aktif'}
                {tab === 'minuta' && 'Minuta'}
                {tab === 'selesai' && 'Selesai'}
                {tab === 'batal' && 'Batal'}
              {tab === 'semua' && 'Semua Proyek'}
              </button>
            ))}
          </div>
        }
      />

      {/* Desktop project workspace */}
      <section className="hidden md:block space-y-4">
        <div className="flex items-center justify-between gap-6">
          <div>
            <h1 className="text-[30px] leading-tight font-extrabold tracking-tight text-slate-900">Manajemen Proyek</h1>
            <p className="mt-1 text-sm text-slate-600">Monitor pekerjaan dan administrasi hukum kantor Notaris Putri.</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center rounded-xl border border-slate-300 bg-white p-1 shadow-sm">
              <button type="button" onClick={() => setProjectView('table')} className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${projectView === 'table' ? 'bg-[#0c2444] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}><Briefcase className="h-4 w-4" />Tabel</button>
              <button type="button" onClick={() => setProjectView('kanban')} className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${projectView === 'kanban' ? 'bg-[#0c2444] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}><KanbanSquare className="h-4 w-4" />Kanban</button>
            </div>
            <button onClick={handleOpenCreateModal} className="flex items-center gap-2 rounded-xl bg-[#0c2444] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#16365f]"><Plus className="h-5 w-5" />Proyek Baru</button>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-3">
          {statCards.map((card) => {
            const Icon = card.icon;
            const tone = card.tone === 'blue' ? 'bg-blue-50 text-blue-600 ring-blue-100' : card.tone === 'green' ? 'bg-emerald-50 text-emerald-600 ring-emerald-100' : card.tone === 'amber' ? 'bg-amber-50 text-amber-600 ring-amber-100' : 'bg-violet-50 text-violet-600 ring-violet-100';
            return <button key={card.key} type="button" onClick={() => { setActiveTab(card.tab); setStatFilter(card.key === 'aktif' ? '' : card.key); setCurrentPage(1); }} className="group rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
              <div className="flex items-center gap-3"><span className={`flex h-12 w-12 items-center justify-center rounded-2xl ring-1 ${tone}`}><Icon className="h-6 w-6" /></span><div><div className="text-3xl font-extrabold leading-none text-slate-900">{card.value}</div><div className="mt-1 text-sm font-medium text-slate-600">{card.label}</div></div></div>
            </button>;
          })}
        </div>

        {oldestActiveProject && <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-rose-900">
          <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-100 text-rose-700"><Clock3 className="h-5 w-5" /></span><div><div className="font-bold">Perhatian Proyek</div><div className="text-sm">Proyek tertua berjalan selama {oldestProjectAge} hari · {getClientName(oldestActiveProject.clientId, oldestActiveProject)}</div></div></div>
          <button type="button" onClick={() => onSelectProject(oldestActiveProject.projectId)} className="flex items-center gap-2 rounded-lg border border-rose-300 bg-white px-4 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-100">Tinjau Proyek<ArrowRight className="h-4 w-4" /></button>
        </div>}

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-2 py-2">
            <div className="flex items-center gap-1">
              {(['aktif', 'minuta', 'selesai', 'batal', 'semua'] as const).map((tab) => {
                const label = tab === 'aktif' ? `Aktif (${activeProjects.length})` : tab === 'minuta' ? 'Minuta' : tab === 'selesai' ? 'Selesai' : tab === 'batal' ? `Batal (${cancelledProjects.length})` : 'Semua Proyek';
                const Icon = tab === 'aktif' ? Layers3 : tab === 'minuta' ? CalendarDays : tab === 'selesai' ? CircleCheck : tab === 'batal' ? CircleX : Briefcase;
                return <button key={tab} type="button" onClick={() => { setActiveTab(tab); setCurrentPage(1); }} className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${activeTab === tab ? 'bg-[#0c2444] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'}`}><Icon className="h-4 w-4" />{label}</button>;
              })}
            </div>
            <span className="pr-3 text-xs text-slate-500">{filteredProjects.length} proyek</span>
          </div>

          <div className="grid grid-cols-[minmax(220px,1fr)_repeat(4,minmax(120px,auto))_auto] gap-2 border-b border-slate-200 bg-slate-50/70 p-3">
            <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input type="text" placeholder="Cari proyek, klien, atau ID..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-[13px] outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" /></div>
            <select value={filterJobType} onChange={(e) => setFilterJobType(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-[13px] text-slate-700 outline-none"><option value="">Jenis Pekerjaan</option>{workflows.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-[13px] text-slate-700 outline-none"><option value="">Status</option><option value="draft">Draft</option><option value="review">Review</option><option value="approval">Approval</option><option value="signing">Signing</option><option value="completed">Completed</option><option value="batal">Batal</option></select>
            <select value={filterPic} onChange={(e) => setFilterPic(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-[13px] text-slate-700 outline-none"><option value="">PIC Klien</option>{staffList.map((staff) => <option key={staff.uid} value={staff.uid}>{staff.name}</option>)}</select>
            <div className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2"><CalendarDays className="h-4 w-4 shrink-0 text-slate-500" /><input aria-label="Tanggal mulai" type="date" value={filterDateFrom} onChange={(e) => setFilterDateFrom(e.target.value)} className="min-w-0 bg-transparent py-2 text-xs outline-none" /><span className="text-slate-300">–</span><input aria-label="Tanggal akhir" type="date" value={filterDateTo} onChange={(e) => setFilterDateTo(e.target.value)} className="min-w-0 bg-transparent py-2 text-xs outline-none" /></div>
            <button type="button" onClick={() => { setSearchTerm(''); setFilterClient(''); setFilterJobType(''); setFilterStatus(''); setFilterPic(''); setFilterDateFrom(''); setFilterDateTo(''); setStatFilter(''); setCurrentPage(1); }} className="flex items-center gap-1.5 px-2 text-sm font-semibold text-slate-600 hover:text-slate-900"><RotateCcw className="h-4 w-4" />Reset</button>
          </div>
        </div>
      </section>

        {/* Project List / Cards */}
        {loading ? (
          <div className="bg-white border border-slate-200/80 rounded-xl shadow-xs overflow-hidden">
            <AppLoader variant="content" message="Memuat daftar proyek..." />
          </div>
        ) : error ? (
          <div className="p-6 bg-red-50 border border-red-200 rounded-xl text-center">
            <span className="text-[13px] text-red-600 font-medium">{error}</span>
          </div>
        ) : filteredProjects.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center bg-white border border-slate-200/80 rounded-xl shadow-sm text-center p-6">
            <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
              <Briefcase className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-800">Tidak ada Proyek</h3>
            <p className="text-[13px] text-slate-500 mt-1 max-w-sm mx-auto">
              {searchTerm || filterClient || filterJobType || filterStatus
                ? 'Tidak ada proyek yang sesuai dengan filter pencarian Anda.'
                : 'Buat proyek pertama Anda untuk mulai mengelola siklus pembuatan akta.'}
            </p>
          </div>
        ) : (
          <>
          {projectView === 'table' ? <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full min-w-[1050px] table-fixed border-collapse text-[13px]">
              <colgroup><col className="w-[4%]" /><col className="w-[15%]" /><col className="w-[22%]" /><col className="w-[26%]" /><col className="w-[16%]" /><col className="w-[8%]" /><col className="w-[9%]" /></colgroup>
              <thead><tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-bold text-slate-700">
                <th className="px-4 py-3">No</th><th className="px-4 py-3">Pekerjaan</th><th className="px-4 py-3">Klien</th><th className="px-4 py-3">Tahapan / Progres</th><th className="px-4 py-3">PIC Klien</th><th className="px-4 py-3">Umur</th><th className="px-4 py-3 text-right">Aksi</th>
              </tr></thead>
              <tbody>
                {paginatedProjects.map((project, index) => {
                  const stageState: Record<string, any> = (project.metadata as any)?.stageState || {};
                  const stageVals = Object.values(stageState);
                  const workflowSteps = WorkflowService.getStaticWorkflow(project.jobType, project.projectType, project.title)?.steps || [];
                  const currentStepIndex = StatusEngine.findStepIndex(workflowSteps, project.currentStep || project.status);
                  const workflowProgress = workflowSteps.length > 0 && currentStepIndex >= 0
                    ? Math.min(100, Math.max(10, Math.round(((currentStepIndex + 1) / workflowSteps.length) * 100)))
                    : 0;
                  const stageProgress = stageVals.length
                    ? Math.round((stageVals.filter((v: any) => v?.status === 'selesai').length / stageVals.length) * 100)
                    : 0;
                  const progress = isProjectCompleted(project.status) ? 100 : Math.max(stageProgress, workflowProgress);
                  const ageDays = Math.max(0, Math.floor((Date.now() - getProjectTime(project.createdAt)) / 86400000));
                  const picClientId = project.clientId || project.clientSnapshot?.id || '';
                  const picDisplay = project.picName || project.clientSnapshot?.picName || project.metadata?.picName || project.clientPic || clientPicNames[picClientId] || '—';
                  const phone = String(project.picPhone || project.clientSnapshot?.picPhone || project.clientSnapshot?.phoneNumber || project.metadata?.picPhone || project.clientContact || '').replace(/[^\d+]/g, '');
                  const normalizedPhone = phone.startsWith('0') ? `62${phone.slice(1)}` : phone.replace(/^\+/, '');
                  const jobLabel = project.projectType || project.title.split(/\s[—-]\s/)[0];
                  return <tr key={project.projectId} className="border-b border-slate-100 last:border-0 hover:bg-blue-50/40">
                    <td className="px-4 py-3 text-slate-500">{(currentPage - 1) * PAGE_SIZE + index + 1}</td>
                    <td className="px-4 py-3"><span className={`inline-flex whitespace-nowrap rounded-full border px-3 py-1 text-xs font-bold ${jobColor(project.jobType)}`}>{jobLabel}</span></td>
                    <td className="px-4 py-3 font-bold leading-snug text-slate-900" title={getClientName(project.clientId, project)}><span className="line-clamp-2">{getClientName(project.clientId, project)}</span></td>
                    <td className="px-4 py-3"><div className="mb-1.5 flex items-center justify-between gap-3"><span className="min-w-0 truncate font-medium text-slate-800">{project.currentStep || project.status}</span><span className="shrink-0 text-xs text-slate-600">{progress}%</span></div><div className="h-2 w-full overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${progress}%` }} /></div></td>
                    <td className="px-4 py-3">{normalizedPhone && <a href={`https://wa.me/${normalizedPhone}`} target="_blank" rel="noreferrer" aria-label={`Chat WhatsApp dengan ${picDisplay !== '—' ? picDisplay : 'PIC klien'}`} title={`Chat WhatsApp dengan ${picDisplay !== '—' ? picDisplay : 'PIC klien'}`} className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-[#00a884] px-2.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#008f70]"><WhatsAppIcon /><span className="max-w-[130px] truncate">{picDisplay !== '—' ? picDisplay : 'PIC Klien'}</span></a>}</td>
                    <td className="px-4 py-3"><span className={`whitespace-nowrap font-bold ${ageDays < 7 ? 'text-emerald-600' : ageDays <= 30 ? 'text-amber-600' : 'text-red-600'}`}>{ageDays} hari</span></td>
                    <td className="px-4 py-3 text-right"><button type="button" onClick={() => onSelectProject(project.projectId)} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 shadow-sm hover:bg-slate-50"><Eye className="h-4 w-4" />Detail</button></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div> : <div className="hidden md:grid grid-cols-4 gap-3">
            {[
              { title: 'Dalam Proses', projects: filteredProjects.filter(isWorking), color: 'border-blue-200 bg-blue-50/40' },
              { title: 'Perlu Tindakan', projects: filteredProjects.filter(isWaiting), color: 'border-amber-200 bg-amber-50/40' },
              { title: 'Selesai', projects: filteredProjects.filter((project) => isProjectCompleted(project.status)), color: 'border-emerald-200 bg-emerald-50/40' },
              { title: 'Batal', projects: filteredProjects.filter((project) => isProjectCancelled(project.status)), color: 'border-rose-200 bg-rose-50/40' },
            ].map((column) => <section key={column.title} className={`min-h-64 rounded-2xl border p-3 ${column.color}`}><h3 className="mb-3 flex items-center justify-between font-bold text-slate-800">{column.title}<span className="rounded-full bg-white px-2.5 py-1 text-xs text-slate-600">{column.projects.length}</span></h3><div className="space-y-2">{column.projects.map((project) => <button key={project.projectId} type="button" onClick={() => onSelectProject(project.projectId)} className="block w-full rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm hover:border-blue-300 hover:shadow"><span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-bold ${jobColor(project.jobType)}`}>{project.projectType || project.jobType}</span><span className="mt-2 block font-bold text-slate-900">{getClientName(project.clientId, project)}</span><span className="mt-1 block text-xs text-slate-500">{project.currentStep || project.status}</span><span className="mt-3 flex items-center justify-between text-xs text-slate-500"><span>{project.picName || project.clientSnapshot?.picName || 'PIC belum diisi'}</span><span>{Math.max(0, Math.floor((Date.now() - getProjectTime(project.createdAt)) / 86400000))} hari</span></span></button>)}</div></section>)}
          </div>}
          <div className="space-y-3 md:hidden">
            {paginatedProjects.map((project, index) => (
              <ProjectHorizontalCard
                key={project.projectId}
                project={project}
                currentUser={currentUser}
                onSelectProject={onSelectProject}
                onDeleteProject={handleDeleteProject}
                onOpenAddActivityModal={handleOpenAddActivity}
                onOpenTasksModal={handleOpenTasks}
                indexNumber={(currentPage - 1) * PAGE_SIZE + index + 1}
                staffList={staffList}
              />
            ))}
          </div>
          </>
        )}

        {/* Pagination Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600 shadow-sm">
          <span>Menampilkan {filteredProjects.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0}–{Math.min(currentPage * PAGE_SIZE, filteredProjects.length)} dari {filteredProjects.length} proyek</span>
          <div className="flex items-center gap-1.5">
            <button type="button" aria-label="Halaman sebelumnya" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={currentPage === 1 || loading} className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
            {visiblePageNumbers.map((pageNumber) => <button key={pageNumber} type="button" onClick={() => setCurrentPage(pageNumber)} disabled={loading} aria-current={currentPage === pageNumber ? 'page' : undefined} className={`h-9 min-w-9 rounded-lg border px-3 font-semibold ${currentPage === pageNumber ? 'border-[#0c2444] bg-[#0c2444] text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>{pageNumber}</button>)}
            <button type="button" aria-label="Halaman berikutnya" onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))} disabled={!hasMore || loading} className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
          </div>
        </div>

        {/* Create Project Modal */}
        {isModalOpen && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-fadeIn">
            <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-lg w-full overflow-hidden animate-slideUp">
              <div className="bg-slate-50 px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="font-bold text-slate-800 text-[15px]">Buat Proyek Baru</h3>
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCreateProject} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
                {/* Select Client */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-wide">Pilih Klien</label>
                  <SearchableClientSelect
                    value={newProjectData.clientId}
                    onChange={(val) => {
                      const matchedClient = findCachedProfile(val);
                      const initialPicTitle = matchedClient?.picTitle || (matchedClient?.picName?.startsWith('Ibu ') ? 'Ibu' : (matchedClient?.picName?.startsWith('Bapak ') ? 'Bapak' : ''));
                      let initialPicName = matchedClient?.picName || (matchedClient as any)?.pic || '';
                      if (initialPicName.startsWith('Bapak ')) initialPicName = initialPicName.replace(/^Bapak\s+/, '');
                      if (initialPicName.startsWith('Ibu ')) initialPicName = initialPicName.replace(/^Ibu\s+/, '');
                      const initialPicPhone = matchedClient?.picPhone || matchedClient?.phoneNumber || (matchedClient as any)?.phone || '';
                      // Reset other fields on client change, prefill PIC info
                      setNewProjectData({
                        ...newProjectData,
                        clientId: val,
                        projectCategory: '',
                        projectType: '',
                        meetingSubject: '',
                        status: '',
                        picTitle: initialPicTitle,
                        picName: initialPicName,
                        picPhone: initialPicPhone
                      });

                      // Ambil PIC dari data master klien langsung jika di cache belum lengkap
                      if (val && (!initialPicName || !initialPicPhone || !matchedClient?.picTitle)) {
                        CompanyService.getCompanyProfile(val).then(fullP => {
                          if (!fullP) return;
                          const pTitle = fullP.picTitle || (fullP.picName?.startsWith('Ibu ') ? 'Ibu' : (fullP.picName?.startsWith('Bapak ') ? 'Bapak' : ''));
                          let pName = fullP.picName || (fullP as any).pic || '';
                          if (pName.startsWith('Bapak ')) pName = pName.replace(/^Bapak\s+/, '');
                          if (pName.startsWith('Ibu ')) pName = pName.replace(/^Ibu\s+/, '');
                          const pPhone = fullP.picPhone || fullP.phoneNumber || (fullP as any).phone || (fullP as any).telepon || '';
                          setNewProjectData(prev => {
                            if (prev.clientId !== val) return prev;
                            return {
                              ...prev,
                              picTitle: prev.picTitle || pTitle,
                              picName: prev.picName || pName,
                              picPhone: prev.picPhone || pPhone
                            };
                          });
                        }).catch(e => console.warn('[ProjectList] Gagal mengambil data PIC master klien:', e));
                      }
                    }}
                    options={modalProfiles}
                    onSearchChange={handleSearchClients}
                  />
                </div>

                {/* Kategori Pekerjaan */}
                {newProjectData.clientId && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-600 uppercase tracking-wide">Kategori Pekerjaan</label>
                    <select
                      required
                      value={newProjectData.projectCategory}
                      onChange={(e) => {
                        const cat = e.target.value as ProjectCategory;
                        setNewProjectData({
                          ...newProjectData,
                          projectCategory: cat,
                          projectType: '',
                          meetingSubject: '',
                          status: ''
                        });
                      }}
                      className="w-full px-3 py-2.5 text-[13px] bg-slate-50 border border-slate-200 hover:border-slate-300 focus:bg-white focus:ring-1 focus:ring-blue-500 rounded-lg outline-none transition-all cursor-pointer"
                    >
                      <option value="">-- Pilih Kategori Pekerjaan --</option>
                      <option value="BODY_LEGAL">Badan Hukum / Usaha</option>
                      <option value="PPAT">Akta PPAT</option>
                      <option value="AGREEMENT">Perjanjian</option>
                      <option value="GENERAL_DEED">Akta Umum</option>
                      <option value="LEGALIZATION">Legalisasi / Waarmerking</option>
                    </select>
                  </div>
                )}

                {/* Jenis Pekerjaan */}
                {newProjectData.projectCategory && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-600 uppercase tracking-wide">Jenis Pekerjaan</label>
                    <select
                      required
                      value={newProjectData.projectType}
                      onChange={(e) => {
                        const type = e.target.value;
                        setNewProjectData({
                          ...newProjectData,
                          projectType: type,
                          status: ''
                        });
                      }}
                      className="w-full px-3 py-2.5 text-[13px] bg-slate-50 border border-slate-200 hover:border-slate-300 focus:bg-white focus:ring-1 focus:ring-blue-500 rounded-lg outline-none transition-all cursor-pointer"
                    >
                      <option value="">-- Pilih Jenis Pekerjaan --</option>
                      {getAvailableProjectTypes().map((type) => (
                        <option key={type} value={type}>{type}</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* SECTION AGENDA PERUBAHAN KHUSUS RUPS LB */}
                {(newProjectData.projectType === 'RUPS LB' || 
                  newProjectData.projectType === 'PKPS RUPS-LB' || 
                  newProjectData.projectType === 'RUPS-LB' ||
                  (newProjectData.projectCategory === 'BODY_LEGAL' && newProjectData.projectType === 'RUPS LB') ||
                  (newProjectData.projectCategory === 'MEETING' && newProjectData.projectType === 'RUPS LB')) && (
                  <div className="space-y-3 bg-purple-50/70 p-4 rounded-xl border border-purple-200/90 animate-fade-in">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-purple-200/60 pb-2.5">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-purple-600"></span>
                          <label className="text-xs font-black text-purple-950 uppercase tracking-wide">
                            Agenda Perubahan RUPS LB
                          </label>
                        </div>
                        <p className="text-[11px] text-purple-700 font-medium mt-0.5">
                          Pilih agenda perubahan yang disetujui / diputuskan dalam proyek RUPS LB ini:
                        </p>
                      </div>

                      {/* Quick Action Buttons */}
                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            setNewProjectData(prev => ({
                              ...prev,
                              changeAgendas: ['pengurus', 'pemegang_saham']
                            }));
                          }}
                          className="px-2 py-1 text-[10px] font-bold bg-white text-purple-700 hover:bg-purple-100/70 border border-purple-200 rounded-md transition-colors shadow-2xs cursor-pointer"
                        >
                          Pengurus & Saham
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setNewProjectData(prev => ({
                              ...prev,
                              changeAgendas: RUPS_LB_AGENDAS.filter(a => a.id !== 'lainnya').map(a => a.id)
                            }));
                          }}
                          className="px-2 py-1 text-[10px] font-bold bg-white text-purple-700 hover:bg-purple-100/70 border border-purple-200 rounded-md transition-colors shadow-2xs cursor-pointer"
                        >
                          Pilih Semua
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setNewProjectData(prev => ({
                              ...prev,
                              changeAgendas: [],
                              customAgendaText: ''
                            }));
                          }}
                          className="px-2 py-1 text-[10px] font-bold bg-white text-slate-500 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors shadow-2xs cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                    </div>

                    {/* Checkboxes Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {RUPS_LB_AGENDAS.map(agenda => {
                        const isChecked = newProjectData.changeAgendas.includes(agenda.id);
                        return (
                          <label 
                            key={agenda.id} 
                            className={`flex items-start gap-2.5 p-2.5 rounded-lg border transition-all cursor-pointer select-none text-[12px] font-semibold ${
                              isChecked 
                                ? 'bg-purple-100/90 border-purple-400 text-purple-950 shadow-2xs' 
                                : 'bg-white/90 border-purple-100 text-slate-700 hover:bg-white hover:border-purple-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {
                                setNewProjectData(prev => {
                                  const exists = prev.changeAgendas.includes(agenda.id);
                                  const updated = exists 
                                    ? prev.changeAgendas.filter(id => id !== agenda.id)
                                    : [...prev.changeAgendas, agenda.id];
                                  return { ...prev, changeAgendas: updated };
                                });
                              }}
                              className="mt-0.5 w-4 h-4 rounded text-purple-600 focus:ring-purple-500 border-purple-300"
                            />
                            <span className="leading-snug flex-1">{agenda.label}</span>
                          </label>
                        );
                      })}
                    </div>

                    {/* Input Agenda Lainnya jika dicentang */}
                    {newProjectData.changeAgendas.includes('lainnya') && (
                      <div className="pt-2 animate-fade-in">
                        <label className="text-[11px] font-bold text-purple-900 block mb-1">
                          Rincian Agenda Perubahan Lainnya:
                        </label>
                        <input
                          type="text"
                          value={newProjectData.customAgendaText}
                          onChange={(e) => setNewProjectData({ ...newProjectData, customAgendaText: e.target.value })}
                          placeholder="Tuliskan agenda perubahan spesifik lainnya..."
                          className="w-full px-3 py-2 text-xs bg-white border border-purple-300 rounded-lg focus:ring-2 focus:ring-purple-400 outline-none"
                        />
                      </div>
                    )}

                    {newProjectData.changeAgendas.length > 0 && (
                      <div className="pt-1 text-[11px] font-bold text-purple-800 flex items-center gap-1.5">
                        <span>✓ {newProjectData.changeAgendas.length} agenda perubahan dipilih</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Preview Judul Proyek (otomatis) */}
                {newProjectData.clientId && newProjectData.projectCategory && newProjectData.projectType && (
                  <div className="space-y-1.5 bg-slate-50 p-3 rounded-lg border border-slate-200">
                    <label className="text-xs font-bold text-slate-600 uppercase tracking-wide block">Judul Proyek (Otomatis)</label>
                    <div className="text-[13px] font-bold text-slate-700 mt-1">
                      {newProjectData.projectType} — {(() => {
                        const profile = modalProfiles.find(c => c.id === newProjectData.clientId);
                        return profile ? formatCompanyNameWithType(profile.companyName, profile.clientType) : '';
                      })()}
                    </div>
                  </div>
                )}

                {/* Tanggal Proyek */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-wide">Tanggal Proyek</label>
                  <input
                    type="date"
                    required
                    value={newProjectData.projectDate}
                    onChange={(e) => setNewProjectData({ ...newProjectData, projectDate: e.target.value })}
                    className="w-full px-4 py-2.5 text-[13px] bg-slate-50 border border-slate-200 hover:border-slate-300 focus:bg-white focus:ring-1 focus:ring-blue-500 rounded-lg outline-none transition-all"
                  />
                </div>

                {/* PIC dan WhatsApp Klien */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-600 uppercase tracking-wide">
                      Nama PIC Klien
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={newProjectData.picTitle}
                        onChange={(e) => setNewProjectData({ ...newProjectData, picTitle: e.target.value })}
                        className="w-28 shrink-0 px-2.5 py-2.5 text-[12.5px] font-semibold bg-slate-50 border border-slate-200 hover:border-slate-300 focus:bg-white focus:ring-1 focus:ring-blue-500 rounded-lg outline-none transition-all cursor-pointer"
                      >
                        <option value="">Tanpa Sapaan</option>
                        <option value="Bapak">Bapak</option>
                        <option value="Ibu">Ibu</option>
                      </select>
                      <input
                        type="text"
                        value={newProjectData.picName}
                        onChange={(e) => setNewProjectData({ ...newProjectData, picName: e.target.value })}
                        placeholder="Contoh: Budi Santoso"
                        className="flex-1 min-w-0 px-4 py-2.5 text-[13px] bg-slate-50 border border-slate-200 hover:border-slate-300 focus:bg-white focus:ring-1 focus:ring-blue-500 rounded-lg outline-none transition-all"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-600 uppercase tracking-wide">
                      No. WhatsApp PIC
                    </label>
                    <input
                      type="tel"
                      value={newProjectData.picPhone}
                      onChange={(e) => setNewProjectData({ ...newProjectData, picPhone: e.target.value })}
                      placeholder="Contoh: 081234567890"
                      className="w-full px-4 py-2.5 text-[13px] bg-slate-50 border border-slate-200 hover:border-slate-300 focus:bg-white focus:ring-1 focus:ring-blue-500 rounded-lg outline-none transition-all font-mono"
                    />
                  </div>
                </div>

                {/* Catatan Inisialisasi */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-wide">Catatan Inisialisasi / Catatan Awal (Optional)</label>
                  <textarea
                    value={newProjectData.comment}
                    onChange={(e) => setNewProjectData({ ...newProjectData, comment: e.target.value })}
                    placeholder="Masukkan catatan transisi awal..."
                    rows={3}
                    className="w-full px-4 py-2.5 text-[13px] bg-slate-50 border border-slate-200 hover:border-slate-300 focus:bg-white focus:ring-1 focus:ring-blue-500 rounded-lg outline-none transition-all resize-none"
                  />
                </div>

                <div className="flex gap-3 justify-end pt-4 border-t border-slate-100 mt-6">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 hover:text-slate-900 font-semibold rounded-lg text-[13px] transition-colors"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg text-[13px] transition-colors flex items-center gap-2 shadow-sm disabled:opacity-50"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Memproses...</span>
                      </>
                    ) : (
                      <span>Inisialisasi Proyek</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modals for Activity Feed, Activity Timeline, and Project Tasks */}
        <AddActivityModal
          isOpen={isAddActivityOpen}
          onClose={() => setIsAddActivityOpen(false)}
          onSubmitComment={handleSubmitActivityComment}
          onSubmitTask={handleSubmitActivityTask}
          onSubmitIssue={handleSubmitActivityIssue}
          currentUser={currentUser}
        />

        <ActivityTimelineModal
          isOpen={isTimelineOpen}
          onClose={() => setIsTimelineOpen(false)}
          project={selectedProjectForModal}
          activities={selectedProjectForModal?.activities}
          onSubmitComment={handleSubmitActivityComment}
        />

        <ProjectTasksModal
          isOpen={isTasksOpen}
          onClose={() => setIsTasksOpen(false)}
          project={selectedProjectForModal}
          tasks={selectedProjectForModal?.tasks}
          onToggleTask={handleToggleTaskStatus}
          onOpenAddTask={() => {
            setIsTasksOpen(false);
            setIsAddActivityOpen(true);
          }}
        />
    </PageContainer>
  );
}

function X({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
  );
}
