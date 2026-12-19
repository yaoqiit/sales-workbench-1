import { Alert, Button, Card, Tag } from 'antd';
import { Link } from 'react-router-dom';
import type { FollowUp } from '../../shared/api';
import {
  FOLLOW_UP_METHOD_LABELS,
  FOLLOW_UP_METHOD_TAG_COLORS,
} from '../../shared/labels';
import { EmptyState, ErrorState, LoadingState } from '../components';
import { formatDateOnly, formatDateTime, getTodayDateOnly } from '../format';
import './followups.css';

export interface FollowUpListProps {
  followUps: readonly FollowUp[];
  archived?: boolean;
  compact?: boolean;
  onEdit?(followUp: FollowUp): void;
  onDelete?(followUp: FollowUp): void;
}

export function FollowUpList({
  followUps,
  archived = false,
  compact = false,
  onEdit,
  onDelete,
}: FollowUpListProps) {
  const today = getTodayDateOnly();
  return (
    <ul className={compact ? 'followup-list followup-list--compact' : 'followup-list'}>
      {followUps.map((item) => {
        const nextDate = item.nextFollowUpDate;
        const nextOverdue = nextDate !== null && nextDate < today;
        return (
          <li
            key={item.id}
            className={compact ? 'followup-item followup-item--compact' : 'followup-item'}
          >
            <div className="followup-item-header">
              <div className="followup-item-meta">
                <Tag color={FOLLOW_UP_METHOD_TAG_COLORS[item.method]}>
                  {FOLLOW_UP_METHOD_LABELS[item.method]}
                </Tag>
                <span className="followup-time">{formatDateTime(item.followUpAt)}</span>
                {nextDate !== null && (
                  <Tag color={nextOverdue ? 'error' : 'processing'}>
                    {nextOverdue
                      ? `下次跟进已逾期：${formatDateOnly(nextDate)}`
                      : `下次跟进：${formatDateOnly(nextDate)}`}
                  </Tag>
                )}
              </div>
              {!archived && !compact && (onEdit !== undefined || onDelete !== undefined) && (
                <div className="followup-item-actions">
                  {onEdit !== undefined && (
                    <Button type="link" size="small" onClick={() => onEdit(item)}>
                      编辑
                    </Button>
                  )}
                  {onDelete !== undefined && (
                    <Button type="link" size="small" danger onClick={() => onDelete(item)}>
                      删除
                    </Button>
                  )}
                </div>
              )}
            </div>
            <p className="followup-item-content">{item.content}</p>
            {item.feedback !== '' && (
              <p className="followup-item-feedback">客户反馈：{item.feedback}</p>
            )}
            {item.dealId !== null && (
              <div className="followup-item-deal">
                关联成交单：
                <Link to={`/deals/${item.dealId}`}>查看成交单 #{item.dealId}</Link>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export interface CustomerFollowUpsTabProps {
  followUps: FollowUp[] | null;
  loading: boolean;
  errorMessage: string | null;
  archived: boolean;
  onRetry(): void;
  onCreate(): void;
  onEdit(followUp: FollowUp): void;
  onDelete(followUp: FollowUp): void;
}

export function CustomerFollowUpsTab({
  followUps,
  loading,
  errorMessage,
  archived,
  onRetry,
  onCreate,
  onEdit,
  onDelete,
}: CustomerFollowUpsTabProps) {
  const count = followUps?.length ?? 0;
  return (
    <Card
      className="ui-card"
      title={`跟进记录（${count}）`}
      extra={
        <Button type="primary" onClick={onCreate} disabled={archived}>
          写跟进
        </Button>
      }
    >
      {archived && (
        <Alert
          type="info"
          showIcon
          role="status"
          className="followup-archived-alert"
          title="客户已归档，跟进记录仅可查看"
        />
      )}
      {loading ? (
        <LoadingState tip="正在加载跟进记录" />
      ) : errorMessage !== null ? (
        <ErrorState title="无法加载跟进记录" message={errorMessage} onRetry={onRetry} />
      ) : followUps === null || followUps.length === 0 ? (
        <EmptyState
          title="暂无跟进记录"
          description="点击右上角“写跟进”，记录第一次沟通并设置下次跟进时间。"
        />
      ) : (
        <FollowUpList
          followUps={followUps}
          archived={archived}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      )}
    </Card>
  );
}
