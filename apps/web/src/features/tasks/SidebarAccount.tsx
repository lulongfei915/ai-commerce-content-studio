import { useState } from 'react';
import { Dropdown, Modal } from 'antd';
import { LogoutOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import { isSharedStudio, roleLabel, studioRoleLabel, type Session } from '../auth/session';
import { creationModes } from './navigation';

export function SidebarAccount({
  session, busy, onLogout,
}: {
  session: Session;
  busy: boolean;
  onLogout: () => void;
}) {
  const [guideOpen, setGuideOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const name = session.email.split('@')[0];
  const sharedStudio = isSharedStudio(session);
  const canCreate = session.permissions.includes('create');
  const canReview = session.permissions.includes('review');
  const canAdopt = session.permissions.includes('adopt');
  const canDownload = session.permissions.includes('download');
  const role = sharedStudio && (session.role === 'admin' || session.role === 'designer')
    ? studioRoleLabel[session.role]
    : roleLabel[session.role];

  return (
    <footer className="work-account">
      <button type="button" className="work-guide" aria-label="使用指南" title="使用指南"
        onClick={() => setGuideOpen(true)}>
        <QuestionCircleOutlined aria-hidden="true" />
        <span className="work-nav-label">使用指南</span>
      </button>
      <Dropdown
        trigger={['click']}
        placement="topLeft"
        autoFocus
        open={menuOpen}
        onOpenChange={setMenuOpen}
        menu={{
          items: [
            { type: 'group', key: 'identity', label: (
              <div className="work-account-info">
                {!sharedStudio && <strong>{session.tenant.name}</strong>}
                <span>{session.email}</span>
                <span>原件下载{canDownload ? '已授权' : '未授权'}</span>
              </div>
            ), children: [] },
            { type: 'divider' },
            { key: 'logout', label: '退出登录', icon: <LogoutOutlined />, disabled: busy },
          ],
          onClick: () => { setMenuOpen(false); onLogout(); },
        }}
      >
        <button type="button" className="work-profile" aria-label={`${name}，${role}，账号菜单`}
          title={`${name} · ${role}`} aria-haspopup="menu" aria-expanded={menuOpen}>
          <span className="work-avatar" aria-hidden="true">{Array.from(name)[0]?.toUpperCase()}</span>
          <span className="work-profile-details"><strong>{name}</strong><small>{role}</small></span>
        </button>
      </Dropdown>
      <Modal open={guideOpen} title="使用指南" footer={null} centered onCancel={() => setGuideOpen(false)}>
        <ol className="work-guide-steps">
          <li>
            <strong>{canCreate ? '新建或继续制作' : '查看任务'}</strong>
            <p>{canCreate
              ? '打开「全部任务 → 新建制作」，选择商品、内容和制作方式。缺少商品可直接添加并上传实拍。已有任务可从列表继续。'
              : '打开「全部任务」，查看商品、制作内容和进度。'}</p>
          </li>
          {canCreate && (
            <li>
              <strong>生成素材</strong>
              <p>选定商品和用途，按需添加参考素材，填写提示词后生成。</p>
              <p>「{creationModes.quick.label}」直接出图或视频，「{creationModes.canvas.label}」用节点组织素材，「{creationModes.batch.label}」一次提交多项。</p>
            </li>
          )}
          {(canCreate || canReview) && (
            <li>
              <strong>审核成果</strong>
              {sharedStudio && canReview ? (
                <p>在「审核中心」按任务对照商品实拍，逐项退回或通过本轮待审素材。主管自制成果符合条件时自动批准。</p>
              ) : canReview ? (
                <p>在「审核中心」对照商品实拍，批准或驳回成果。</p>
              ) : (
                <p>{sharedStudio
                  ? '在「本次交付」选齐成品后，提交任务给运营主管审核。按退回意见替换版本，再提交复审。'
                  : '成果归档后由有审核权限的成员审核。被驳回时，按审核意见返工。'}</p>
              )}
            </li>
          )}
          <li>
            <strong>{canAdopt || canDownload ? '交付素材' : '查看交付进度'}</strong>
            <p>在「资产与交付 → 本次交付」，按 SKU 查看配齐进度。
              {canDownload && (sharedStudio ? ' 交付清单全部通过后，可下载单件或导出交付包。'
                : ' 有已采用的版本即可导出交付包。')}</p>
            <p>公司素材仅收录已批准版本。{canCreate && '选择同 SKU 的兼容草稿即可引用，来源和版本会随引用保存，新产出单独审核。'}</p>
          </li>
        </ol>
      </Modal>
    </footer>
  );
}
