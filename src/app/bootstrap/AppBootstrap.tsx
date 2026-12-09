import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { ProjectService } from '../../services/ProjectService';

interface AppBootstrapProps {
  activeProjectContext: string | null;
  setActiveProjectContext: (id: string | null) => void;
  setEditingRupstId: (id: string | null) => void;
  setEditingProjectId: (id: string | null) => void;
  setEditingPendirianId: (id: string | null) => void;
  setEditingPPATId?: (id: string | null) => void;
  setActiveProjectJobType: (jobType: string | null) => void;
  setPresetLoadedForProject: (id: string | null) => void;
}

export const AppBootstrap: React.FC<AppBootstrapProps> = ({
  activeProjectContext,
  setActiveProjectContext,
  setEditingRupstId,
  setEditingProjectId,
  setEditingPendirianId,
  setEditingPPATId,
  setActiveProjectJobType,
  setPresetLoadedForProject
}) => {
  const location = useLocation();

  // 1. URL search params listener & navigator
  // Parameter ?id= / ?projectId= sengaja DIPERTAHANKAN di URL supaya reload
  // membuka lagi dokumen yang sama. Sebelumnya parameter dihapus di sini,
  // sehingga reload selalu jatuh ke daftar draft.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const projId = params.get('projectId');
    const docId = params.get('id');

    if (projId || docId) {
      if (projId) {
        setActiveProjectContext(projId);
      }

      if (docId) {
        if (location.pathname === '/rupst') {
          setEditingRupstId(docId);
        } else if (location.pathname === '/rupslb') {
          setEditingProjectId(docId);
        } else if (location.pathname === '/pendirian') {
          setEditingPendirianId(docId);
        } else if (location.pathname === '/ppat' && setEditingPPATId) {
          setEditingPPATId(docId);
        }
      } else {
        if (location.pathname === '/rupst') {
          setEditingRupstId('new');
        } else if (location.pathname === '/rupslb') {
          setEditingProjectId('new');
        } else if (location.pathname === '/pendirian') {
          setEditingPendirianId('new');
        } else if (location.pathname === '/ppat' && setEditingPPATId) {
          setEditingPPATId('new');
        }
      }
    } else if (!activeProjectContext) {
      // URL polos di halaman dokumen (mis. tombol Back browser dari form
      // kembali ke daftar) berarti tidak ada dokumen yang sedang dibuka.
      if (location.pathname === '/rupst') {
        setEditingRupstId(null);
      } else if (location.pathname === '/rupslb') {
        setEditingProjectId(null);
      } else if (location.pathname === '/pendirian') {
        setEditingPendirianId(null);
      }
    }
  }, [location.search, location.pathname, activeProjectContext, setActiveProjectContext, setEditingRupstId, setEditingProjectId, setEditingPendirianId, setEditingPPATId]);

  // 2. Preset reset listener
  useEffect(() => {
    setPresetLoadedForProject(null);
  }, [activeProjectContext, setPresetLoadedForProject]);

  // 3. Active project job type fetcher
  useEffect(() => {
    if (activeProjectContext) {
      ProjectService.getProject(activeProjectContext)
        .then((proj) => {
          if (proj) {
            setActiveProjectJobType(proj.jobType);
          }
        })
        .catch((err) => {
          console.error("Error fetching active project details:", err);
        });
    } else {
      setActiveProjectJobType(null);
    }
  }, [activeProjectContext, setActiveProjectJobType]);

  return null;
};
