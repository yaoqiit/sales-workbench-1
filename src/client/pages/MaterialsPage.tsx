import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Input,
  Select,
  Space,
  Table,
  Tag,
  type TableProps,
} from 'antd';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type {
  CustomerOption,
  MaterialCategory,
  MaterialListData,
  MaterialListQuery,
  MaterialListItem,
} from '../../shared/api';
import {
  MATERIAL_CATEGORY_LABELS,
  MATERIAL_CATEGORY_OPTIONS,
  MATERIAL_CATEGORY_TAG_COLORS,
} from '../../shared/labels';
import { ApiClientError, customerApi, materialApi } from '../api';
import { EmptyState, ErrorState, LoadingState, PageContainer } from '../components';
import { formatDateTime } from '../format';
import './materials.css';

const MAX_MATERIAL_SIZE_BYTES = 10 * 1024 * 1024;
const ACCEPT_EXTENSIONS =
  '.pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip';
const ALLOWED_EXTENSIONS = new Set(
  ACCEPT_EXTENSIONS.split(',').map((item) => item.trim().toLowerCase()),
);

interface MaterialFilterDraft {
  keyword: string;
  category?: MaterialCategory;
  customerId?: number;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function deriveMaterialName(fileName: string): string {
  const dotIndex = fileName.lastIndexOf('.');
  const base = dotIndex > 0 ? fileName.slice(0, dotIndex) : fileName;
  return base.slice(0, 100);
}

function validateFile(file: File): string | null {
  const dotIndex = file.name.lastIndexOf('.');
  const extension = dotIndex >= 0 ? file.name.slice(dotIndex).toLowerCase() : '';
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    return '仅支持 PDF、图片、Word/Excel/PPT、TXT、CSV 或 ZIP 文件';
  }
  if (file.size <= 0) {
    return '文件内容为空，请重新选择';
  }
  if (file.size > MAX_MATERIAL_SIZE_BYTES) {
    return '文件大小不能超过 10MB';
  }
  return null;
}

function parsePositiveInt(raw: string | null): number | undefined {
  if (raw === null || !/^[1-9]\d*$/.test(raw)) {
    return undefined;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

export function MaterialsPage() {
  const { message, modal } = AntdApp.useApp();
  const [searchParams] = useSearchParams();
  const initialCustomerId = useMemo(
    () => parsePositiveInt(searchParams.get('customerId')),
    [searchParams],
  );
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [draft, setDraft] = useState<MaterialFilterDraft>({
    keyword: '',
    customerId: initialCustomerId,
  });
  const [applied, setApplied] = useState<MaterialFilterDraft>({
    keyword: '',
    customerId: initialCustomerId,
  });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [data, setData] = useState<MaterialListData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadName, setUploadName] = useState('');
  const [uploadCategory, setUploadCategory] = useState<MaterialCategory>('other');
  const [uploadCustomerId, setUploadCustomerId] = useState<number | undefined>(
    initialCustomerId,
  );
  const [uploadRemark, setUploadRemark] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadCardRef = useRef<HTMLDivElement | null>(null);

  const reload = useCallback(() => {
    setReloadKey((value) => value + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    customerApi
      .options()
      .then((list) => {
        if (!cancelled) {
          setCustomers(list);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (searchParams.get('upload') === '1') {
      const node = uploadCardRef.current;
      if (node !== null && typeof node.scrollIntoView === 'function') {
        node.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [searchParams]);

  const query = useMemo<MaterialListQuery>(
    () => ({
      keyword: applied.keyword.trim() === '' ? undefined : applied.keyword.trim(),
      category: applied.category,
      customerId: applied.customerId,
      page,
      pageSize,
    }),
    [applied, page, pageSize],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMessage(null);
    materialApi
      .list(query)
      .then((result) => {
        if (!cancelled) {
          setData(result);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof ApiClientError ? error.message : '加载资料列表失败，请稍后重试',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [query, reloadKey]);

  const handleSearch = () => {
    setApplied(draft);
    setPage(1);
  };

  const handleReset = () => {
    const reset: MaterialFilterDraft = { keyword: '', customerId: undefined };
    setDraft(reset);
    setApplied(reset);
    setPage(1);
  };

  const clearSelectedFile = () => {
    setSelectedFile(null);
    setUploadName('');
    setUploadError(null);
    if (fileInputRef.current !== null) {
      fileInputRef.current.value = '';
    }
  };

  const handleFile = (file: File | null | undefined) => {
    setUploadError(null);
    if (file === null || file === undefined) {
      return;
    }
    const validationError = validateFile(file);
    if (validationError !== null) {
      setUploadError(validationError);
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
    setUploadName(deriveMaterialName(file.name));
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    handleFile(file);
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!uploading) {
      setDragActive(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (uploading) {
      return;
    }
    handleFile(event.dataTransfer.files?.[0]);
  };

  const handleUpload = async () => {
    if (selectedFile === null) {
      setUploadError('请先选择要上传的文件');
      return;
    }
    const name = uploadName.trim();
    if (name === '') {
      setUploadError('请填写资料名称');
      return;
    }
    if (name.length > 100) {
      setUploadError('资料名称不能超过 100 个字符');
      return;
    }
    if (uploadRemark.trim().length > 500) {
      setUploadError('备注不能超过 500 个字符');
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      await materialApi.upload(
        {
          fileName: selectedFile.name,
          name,
          category: uploadCategory,
          customerId: uploadCustomerId ?? null,
          remark: uploadRemark.trim(),
        },
        selectedFile,
      );
      message.success('资料上传成功');
      setSelectedFile(null);
      setUploadName('');
      setUploadCategory('other');
      setUploadRemark('');
      if (fileInputRef.current !== null) {
        fileInputRef.current.value = '';
      }
      setPage(1);
      setApplied({ keyword: '', customerId: undefined });
      setDraft({ keyword: '', customerId: undefined });
      reload();
    } catch (error) {
      setUploadError(error instanceof ApiClientError ? error.message : '上传失败，请稍后重试');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = (material: MaterialListItem) => {
    modal.confirm({
      title: '确认删除该资料？',
      content: `删除「${material.name}」后，文件将从本地存储中移除且不可恢复。`,
      okText: '确认删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          await materialApi.remove(material.id);
          message.success('资料已删除');
          if (data !== null && data.items.length === 1 && page > 1) {
            setPage(page - 1);
          } else {
            reload();
          }
        } catch (error) {
          message.error(error instanceof ApiClientError ? error.message : '删除资料失败，请稍后重试');
        }
      },
    });
  };

  const columns: NonNullable<TableProps<MaterialListItem>['columns']> = [
    {
      title: '资料名称',
      dataIndex: 'name',
      key: 'name',
      render: (value: string, record) => (
        <div className="material-name-cell">
          <div className="material-name-main">{value}</div>
          {record.remark !== '' && <div className="material-name-sub">备注：{record.remark}</div>}
        </div>
      ),
    },
    {
      title: '类别',
      dataIndex: 'category',
      key: 'category',
      width: 110,
      render: (value: MaterialCategory) => (
        <Tag color={MATERIAL_CATEGORY_TAG_COLORS[value]}>
          {MATERIAL_CATEGORY_LABELS[value]}
        </Tag>
      ),
    },
    {
      title: '关联客户',
      dataIndex: 'customerName',
      key: 'customerName',
      width: 200,
      render: (value: string | null, record) =>
        value === null || record.customerId === null ? (
          <span className="material-muted">未关联客户</span>
        ) : (
          <Link to={`/customers/${record.customerId}`}>{value}</Link>
        ),
    },
    {
      title: '文件',
      dataIndex: 'originalFileName',
      key: 'originalFileName',
      width: 230,
      render: (value: string, record) => (
        <div className="material-file-cell">
          <div className="material-file-name">{value}</div>
          <div className="material-file-size">{formatFileSize(record.sizeBytes)}</div>
        </div>
      ),
    },
    {
      title: '上传时间',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 150,
      render: (value: string) => formatDateTime(value),
    },
    {
      title: '操作',
      key: 'actions',
      width: 130,
      render: (_value, record) => (
        <Space size="small">
          <a
            className="material-download-link"
            href={materialApi.downloadUrl(record.id)}
            download={record.originalFileName}
          >
            下载
          </a>
          <Button type="link" size="small" danger onClick={() => handleDelete(record)}>
            删除
          </Button>
        </Space>
      ),
    },
  ];

  const header = (
    <div className="ui-page-header">
      <div className="ui-page-heading">
        <h1 className="ui-page-title">资料中心</h1>
        <p className="ui-page-desc">
          上传并管理产品资料、报价方案、合同文件与票据凭证；文件仅保存在本机目录，可随时下载或删除。
        </p>
      </div>
    </div>
  );

  if (loading && data === null && errorMessage === null) {
    return (
      <PageContainer>
        {header}
        <LoadingState tip="正在加载资料列表" />
      </PageContainer>
    );
  }

  if (errorMessage !== null && data === null) {
    return (
      <PageContainer>
        {header}
        <ErrorState title="无法加载资料列表" message={errorMessage} onRetry={reload} />
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      {header}

      <div ref={uploadCardRef}>
        <Card className="ui-card material-upload-card" title="上传资料">
          {uploadError !== null && (
            <Alert
              type="error"
              showIcon
              role="alert"
              className="material-upload-alert"
              title={uploadError}
            />
          )}
          <input
            ref={fileInputRef}
            type="file"
            className="material-file-input"
            aria-label="选择要上传的文件"
            accept={ACCEPT_EXTENSIONS}
            onChange={handleFileInputChange}
          />
          <div
            className={
              dragActive ? 'material-dropzone material-dropzone--active' : 'material-dropzone'
            }
            role="button"
            tabIndex={0}
            aria-label="点击或拖拽上传资料"
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <div className="material-dropzone-title">
              {selectedFile === null
                ? '点击选择文件，或将文件拖拽到此处'
                : '已选择文件，点击可更换，或将新文件拖拽到此处'}
            </div>
            <div className="material-dropzone-hint">
              支持 PDF、图片、Word/Excel/PPT、TXT、CSV、ZIP，单个文件不超过 10MB
            </div>
          </div>
          {selectedFile !== null && (
            <div className="material-selected-file">
              <span className="material-selected-info">
                已选择：<strong>{selectedFile.name}</strong>（{formatFileSize(selectedFile.size)}）
              </span>
              <Space size="small">
                <Button
                  size="small"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  更换文件
                </Button>
                <Button size="small" disabled={uploading} onClick={clearSelectedFile}>
                  移除
                </Button>
              </Space>
            </div>
          )}
          <div className="material-upload-grid">
            <label className="material-field material-field--wide">
              <span className="material-field-label">资料名称</span>
              <Input
                value={uploadName}
                maxLength={100}
                showCount
                disabled={uploading}
                placeholder="如“2026 产品报价单”“XX 客户合同”"
                onChange={(event) => setUploadName(event.target.value)}
              />
            </label>
            <label className="material-field">
              <span className="material-field-label">资料类别</span>
              <Select
                value={uploadCategory}
                disabled={uploading}
                options={MATERIAL_CATEGORY_OPTIONS.map((option) => ({ ...option }))}
                onChange={(value) => setUploadCategory(value)}
              />
            </label>
            <label className="material-field">
              <span className="material-field-label">关联客户</span>
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                value={uploadCustomerId}
                disabled={uploading}
                placeholder="选填，不关联则为公共资料"
                options={customers.map((item) => ({ value: item.id, label: item.name }))}
                onChange={(value) => setUploadCustomerId(value)}
              />
            </label>
            <label className="material-field material-field--full">
              <span className="material-field-label">备注</span>
              <Input
                value={uploadRemark}
                maxLength={500}
                disabled={uploading}
                placeholder="补充资料版本、用途或说明（选填）"
                onChange={(event) => setUploadRemark(event.target.value)}
              />
            </label>
          </div>
          <div className="material-upload-actions">
            <Button
              type="primary"
              loading={uploading}
              onClick={() => {
                void handleUpload();
              }}
            >
              上传资料
            </Button>
            <span className="material-upload-tip">
              上传后自动出现在资料列表，文件保存在本机 data/uploads 目录。
            </span>
          </div>
        </Card>
      </div>

      {errorMessage !== null && (
        <Alert
          type="error"
          showIcon
          role="alert"
          className="material-list-alert"
          title={errorMessage}
          action={
            <Button size="small" onClick={reload}>
              重试
            </Button>
          }
        />
      )}

      <Card className="ui-card material-filter-card">
        <div className="material-filter-grid">
          <label className="material-field material-field--wide">
            <span className="material-field-label">关键词</span>
            <Input
              value={draft.keyword}
              allowClear
              placeholder="搜索资料名称、文件名、备注或客户"
              onChange={(event) => {
                const keyword = event.target.value;
                setDraft((previous) => ({ ...previous, keyword }));
              }}
              onPressEnter={handleSearch}
            />
          </label>
          <label className="material-field">
            <span className="material-field-label">资料类别</span>
            <Select
              allowClear
              value={draft.category}
              placeholder="全部类别"
              options={MATERIAL_CATEGORY_OPTIONS.map((option) => ({ ...option }))}
              onChange={(value) => {
                setDraft((previous) => ({ ...previous, category: value }));
              }}
            />
          </label>
          <label className="material-field">
            <span className="material-field-label">关联客户</span>
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              value={draft.customerId}
              placeholder="全部客户"
              options={customers.map((item) => ({ value: item.id, label: item.name }))}
              onChange={(value) => {
                setDraft((previous) => ({ ...previous, customerId: value }));
              }}
            />
          </label>
        </div>
        <div className="material-filter-actions">
          <Button type="primary" onClick={handleSearch}>
            查询
          </Button>
          <Button onClick={handleReset}>重置</Button>
        </div>
      </Card>

      <Card className="ui-card" title={`资料列表（${data?.total ?? 0}）`}>
        <Table<MaterialListItem>
          rowKey="id"
          size="middle"
          loading={loading}
          columns={columns}
          dataSource={data?.items ?? []}
          scroll={{ x: 1040 }}
          locale={{
            emptyText: (
              <EmptyState
                title="暂无资料"
                description="在上方上传区域选择文件并填写资料信息，上传后会显示在这里。"
              />
            ),
          }}
          pagination={{
            current: page,
            pageSize,
            total: data?.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50, 100],
            showTotal: (total) => `共 ${total} 条`,
            onChange: (nextPage, nextPageSize) => {
              if (nextPageSize !== pageSize) {
                setPageSize(nextPageSize);
                setPage(1);
              } else {
                setPage(nextPage);
              }
            },
          }}
        />
      </Card>
    </PageContainer>
  );
}
