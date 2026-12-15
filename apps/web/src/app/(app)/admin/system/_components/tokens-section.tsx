'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Copy, Loader2, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiError, api } from '@/lib/api/client';
import type {
  AuthTokenSummary,
  CreatedAuthToken,
  Paginated,
  ProjectSummary,
  TokenScope,
} from '@/lib/api/types';
import { useCollapsibleSection } from '@/lib/hooks/use-collapsible-section';
import { formatDate } from '@/lib/utils';

export function TokensSection(): JSX.Element {
  const t = useTranslations('admin.tokens');
  const queryClient = useQueryClient();
  const [cardOpen, toggleCard] = useCollapsibleSection('tokens');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState('');
  const [projectPage, setProjectPage] = useState(1);
  const [projectLabel, setProjectLabel] = useState('');
  const [scope, setScope] = useState<TokenScope>('mcp');
  const [showToken, setShowToken] = useState<CreatedAuthToken | null>(null);

  const tokens = useQuery({
    queryKey: ['tokens'],
    queryFn: () => api.get<AuthTokenSummary[]>('/auth/tokens'),
    enabled: cardOpen,
  });

  const projects = useQuery({
    queryKey: ['token-projects', projectPage],
    queryFn: () =>
      api.get<Paginated<ProjectSummary>>('/projects', { query: { limit: 50, page: projectPage } }),
    enabled: dialogOpen,
  });

  const create = useMutation({
    mutationFn: (body: {
      name: string;
      scope: TokenScope;
      projectId?: string;
      expiresInDays?: number;
    }) => api.post<CreatedAuthToken>('/auth/tokens', body),
    onSuccess: (token) => {
      queryClient.invalidateQueries({ queryKey: ['tokens'] });
      setShowToken(token);
      setDialogOpen(false);
      setName('');
      setProjectId('');
      setProjectLabel('');
      setProjectPage(1);
      setScope('mcp');
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Failed'),
  });

  const revoke = useMutation({
    mutationFn: (id: string) => api.delete(`/auth/tokens/${encodeURIComponent(id)}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tokens'] });
      toast.success('Revoked');
    },
  });

  const copy = (value: string): void => {
    navigator.clipboard.writeText(value).then(() => toast.success('Copied'));
  };

  return (
    <Card id="tokens">
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <button type="button" className="flex-1 cursor-pointer text-left" onClick={toggleCard}>
          <CardTitle className="flex items-center gap-2">
            {cardOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            {t('title')}
          </CardTitle>
          <CardDescription>{t('subtitle')}</CardDescription>
        </button>
        {cardOpen && (
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="size-4" /> {t('create')}
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t('create')}</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="tk-name">{t('name')}</Label>
                  <Input id="tk-name" value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tk-project">{t('project')}</Label>
                  <Select
                    value={projectId || 'global'}
                    onValueChange={(id) => {
                      setProjectId(id === 'global' ? '' : id);
                      setProjectLabel(
                        projects.data?.items.find((project) => project.id === id)?.name ?? '',
                      );
                      if (id !== 'global' && scope === 'admin') setScope('mcp');
                    }}
                  >
                    <SelectTrigger id="tk-project">
                      <SelectValue>{projectId ? projectLabel : t('global')}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="global">{t('global')}</SelectItem>
                      {projects.data?.items.map((project) => (
                        <SelectItem key={project.id} value={project.id}>
                          {project.name} ({project.slug})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {(projectPage > 1 || (projects.data?.total ?? 0) > 50) && (
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={projectPage === 1}
                        onClick={() => setProjectPage(projectPage - 1)}
                      >
                        {t('previous')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={projectPage * 50 >= (projects.data?.total ?? 0)}
                        onClick={() => setProjectPage(projectPage + 1)}
                      >
                        {t('next')}
                      </Button>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {t(projectId ? 'projectExpiry' : 'globalHint')}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tk-scope">{t('scope')}</Label>
                  <Select value={scope} onValueChange={(v) => setScope(v as TokenScope)}>
                    <SelectTrigger id="tk-scope">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {!projectId && <SelectItem value="admin">{t('scopes.admin')}</SelectItem>}
                      <SelectItem value="mcp">{t('scopes.mcp')}</SelectItem>
                      <SelectItem value="read_only">{t('scopes.read_only')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <DialogFooter>
                <Button
                  disabled={!name || create.isPending}
                  onClick={() =>
                    create.mutate({
                      name,
                      scope,
                      ...(projectId ? { projectId, expiresInDays: 90 } : {}),
                    })
                  }
                >
                  {create.isPending && <Loader2 className="animate-spin" />}
                  {t('create')}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </CardHeader>

      {cardOpen && (
        <CardContent>
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('name')}</TableHead>
                  <TableHead>{t('scope')}</TableHead>
                  <TableHead>{t('lastUsed')}</TableHead>
                  <TableHead>{t('expires')}</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tokens.isLoading &&
                  Array.from({ length: 3 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={5}>
                        <Skeleton className="h-5 w-full" />
                      </TableCell>
                    </TableRow>
                  ))}
                {tokens.data?.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground">
                      No tokens.
                    </TableCell>
                  </TableRow>
                )}
                {tokens.data?.map((token) => (
                  <TableRow key={token.id}>
                    <TableCell className="font-medium">{token.name}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{token.scope}</Badge>
                      {token.projectId && (
                        <div className="mt-1 text-xs text-muted-foreground" title={token.projectId}>
                          {t('project')}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {token.lastUsedAt ? formatDate(token.lastUsedAt) : '—'}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {token.expiresAt ? formatDate(token.expiresAt) : '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => revoke.mutate(token.id)}
                        aria-label={t('revoke')}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      )}

      <Dialog open={!!showToken} onOpenChange={() => setShowToken(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{showToken?.name}</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">{t('plaintextWarning')}</p>
          <pre className="overflow-auto rounded-md bg-muted/40 p-3 font-mono text-xs scrollbar-thin">
            {showToken?.token}
          </pre>
          <DialogFooter>
            <Button onClick={() => showToken && copy(showToken.token)}>
              <Copy /> Copy
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
