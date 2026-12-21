import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Cloud, Folder, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge, Card, Input } from '@/components/ui/primitives';
import { toast } from 'sonner';

export function LibrariesPage() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const [creating, setCreating] = useState(false);
  const [armedDelete, setArmedDelete] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['libraries'],
    queryFn: () => api.libraries(),
  });

  const createMut = useMutation({
    mutationFn: () => api.createLibrary({ name: name.trim(), sources: driveUrl.trim() ? [{ drive: driveUrl.trim() }] : [] }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['libraries'] });
      qc.invalidateQueries({ queryKey: ['movies'] });
      setName('');
      setDriveUrl('');
      setCreating(false);
      toast.success('Library created');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not create library'),
  });

  const refreshMut = useMutation({
    mutationFn: (id: string) => api.refreshLibrary(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['libraries'] });
      qc.invalidateQueries({ queryKey: ['movies'] });
      toast.success('Library refreshed');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Refresh failed'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.deleteLibrary(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['libraries'] });
      qc.invalidateQueries({ queryKey: ['movies'] });
      setArmedDelete(null);
      toast.success('Library deleted');
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Delete failed'),
  });

  return (
    <div className="px-4 md:px-6 py-5 space-y-5 max-w-3xl">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold tracking-tight">Libraries</h1>
          <p className="text-xs text-muted-foreground">Group shared Google Drive folders (and PC folders) for your rooms.</p>
        </div>
        {data?.canManage && (
          <Button size="sm" onClick={() => setCreating((v) => !v)}>
            <Plus className="h-4 w-4" /> New library
          </Button>
        )}
      </div>

      {creating && (
        <Card className="p-4 space-y-3">
          <h2 className="text-sm font-semibold">Create library</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) createMut.mutate();
            }}
            className="space-y-3"
          >
            <Input placeholder="Library name (e.g. Weekend Films)" value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} />
            <Input placeholder="Google Drive folder link (optional)" value={driveUrl} onChange={(e) => setDriveUrl(e.target.value)} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => setCreating(false)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={createMut.isPending}>Save</Button>
            </div>
          </form>
        </Card>
      )}

      {isLoading && <p className="text-sm text-muted-foreground">Loading libraries…</p>}

      <div className="space-y-3">
        {(data?.libraries || []).map((lib) => {
          const sources = Array.isArray(lib.sources) ? lib.sources : [];
          return (
            <Card key={lib.id} className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-sm">{lib.name}</div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => refreshMut.mutate(lib.id)}
                    disabled={refreshMut.isPending}
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Refresh
                  </Button>
                  {lib.mine && (
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        if (armedDelete !== lib.id) {
                          setArmedDelete(lib.id);
                          setTimeout(() => setArmedDelete((v) => (v === lib.id ? null : v)), 3500);
                          return;
                        }
                        deleteMut.mutate(lib.id);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {armedDelete === lib.id ? 'Sure?' : 'Delete'}
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                {sources.length === 0 && <p className="text-xs text-muted-foreground">No folders added yet.</p>}
                {sources.map((s, idx) => (
                  <div key={idx} className="flex items-center justify-between rounded-lg bg-secondary/50 px-3 py-2 text-xs">
                    <span className="flex items-center gap-2 min-w-0">
                      {s.type === 'drive' || s.drive ? (
                        <Badge variant="primary"><Cloud className="h-3 w-3" /> Drive</Badge>
                      ) : (
                        <Badge variant="success"><Folder className="h-3 w-3" /> PC</Badge>
                      )}
                      <span className="truncate font-medium">{s.name || s.id || s.folder}</span>
                    </span>
                    {s.count != null && (
                      <span className="text-muted-foreground shrink-0">
                        {s.count} {s.count === 1 ? 'video' : 'videos'}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          );
        })}

        {!isLoading && (data?.libraries || []).length === 0 && (
          <Card className="p-6 text-center text-sm text-muted-foreground">
            No libraries yet. Add a shared Google Drive folder to browse films directly in rooms.
          </Card>
        )}
      </div>
    </div>
  );
}
