import React, {useSyncExternalStore} from 'react';
import {taskStore} from '../core/store.ts';

/**
 * AI 服务配置面板（React 19 组件）。
 */
export function ProviderPanel({
  loading,
  config,
  loadError,
  isOwner,
  onActivate,
  onEdit,
  onTest,
  onDiagnose,
  onReload,
}) {
  const tasks=useSyncExternalStore(taskStore.subscribe,taskStore.getSnapshot);
  const busy=Boolean(tasks.active.providers);
  if (loading) {
    return <p className="hint">正在读取服务配置…</p>;
  }

  if (!config) {
    if (!loadError) return null;
    return (
      <button type="button" className="outline" onClick={onReload}>
        重新读取
      </button>
    );
  }

  const secure = Boolean(config.secureStorage);
  const providers = Array.isArray(config.providers) ? config.providers : [];

  return (
    <>
      {!secure && (
        <p className="notice-box provider-security">密钥存储未连接</p>
      )}
      {busy && <p className="hint" role="status">{tasks.active.providers}…</p>}
      <div className="provider-list">
        {providers.map(provider => {
          const name = provider.name || '未命名服务';
          const canTest = Boolean(provider.hasKey && secure);
          const canActivate = Boolean(!provider.active && provider.hasKey && secure);
          return (
            <article
              key={provider.id}
              className={`provider-card${provider.active ? ' is-active' : ''}`}
            >
              <div className="provider-card-head">
                <h3>{name}</h3>
                <span className="pill">
                  {provider.active ? '当前使用' : '备用配置'}
                </span>
              </div>
              <p className="provider-model">{provider.model || '未填写模型'}</p>
              <p className="provider-endpoint">{provider.baseUrl}</p>
              {!provider.hasKey && <p className="hint">未配置密钥</p>}
              <div className="provider-card-actions">
                <button
                  type="button"
                  className="outline"
                  aria-label={`${provider.active ? '已启用 ' : '启用 '}${name}`}
                  disabled={busy || !canActivate}
                  onClick={() => onActivate(provider)}
                >
                  {provider.active ? '已启用' : '启用'}
                </button>
                <button
                  type="button"
                  className="text-btn"
                  aria-label={`编辑 ${name}`}
                  disabled={busy}
                  onClick={() => onEdit(provider)}
                >
                  编辑
                </button>
                <button
                  type="button"
                  className="text-btn"
                  aria-label={`测试连接 ${name}`}
                  disabled={busy || !canTest}
                  onClick={() => onTest(provider)}
                >
                  测试连接
                </button>
                {isOwner && (
                  <button
                    type="button"
                    className="text-btn"
                    aria-label={`网络诊断 ${name}（不调用模型）`}
                    disabled={busy}
                    onClick={() => onDiagnose(provider)}
                  >
                    网络诊断
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      <div className="provider-footer">
        <button type="button" className="text-btn" onClick={onReload}>
          刷新
        </button>
      </div>
    </>
  );
}
