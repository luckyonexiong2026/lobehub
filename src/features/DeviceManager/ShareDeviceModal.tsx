'use client';

import type { DeviceListItem, DeviceVisibility } from '@lobechat/types';
import { Checkbox, Flexbox, Tag, Text } from '@lobehub/ui';
import { Button, createModal, Segmented, useModalContext } from '@lobehub/ui/base-ui';
import { createStaticStyles, cssVar, cx } from 'antd-style';
import { t } from 'i18next';
import { memo, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useWorkspaces } from '@/business/client/hooks/useWorkspaces';
import { message } from '@/components/AntdStaticMethods';
import { createWorkspaceLambdaClient } from '@/libs/trpc/client';

import { refreshDeviceList } from './const';

const styles = createStaticStyles(({ css }) => ({
  row: css`
    cursor: pointer;

    padding-block: 8px;
    padding-inline: 8px;
    border-radius: ${cssVar.borderRadius};

    transition: background 0.15s ease;

    &:hover {
      background: ${cssVar.colorFillTertiary};
    }
  `,
  rowDisabled: css`
    cursor: not-allowed;
    opacity: 0.55;

    &:hover {
      background: transparent;
    }
  `,
}));

interface ShareDeviceContentProps {
  device: DeviceListItem;
}

/**
 * Body of the "share to workspace" modal opened from a personal device row.
 * Each tick fans out to `device.shareDeviceToWorkspace` under that workspace's
 * scope via `createWorkspaceLambdaClient` — the personal settings page has no
 * active workspace context to inherit.
 */
const ShareDeviceContent = memo<ShareDeviceContentProps>(({ device }) => {
  const { t: tSetting } = useTranslation('setting');
  const { close, setCanDismissByClickOutside } = useModalContext();
  const workspaces = useWorkspaces();

  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [visibility, setVisibility] = useState<DeviceVisibility>('private');
  const [sharing, setSharing] = useState(false);

  // Workspaces this device already lives in — shown as "shared", not re-tickable.
  const sharedIds = useMemo(
    () => new Set((device.sharedWorkspaces ?? []).map((s) => s.workspaceId)),
    [device.sharedWorkspaces],
  );

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleShare = async () => {
    const targets = workspaces.filter((w) => selected.has(w.id));
    if (targets.length === 0) return;

    setSharing(true);
    // Lock dismissal so the fan-out can't be interrupted mid-flight.
    setCanDismissByClickOutside?.(false);
    let succeeded = 0;
    try {
      for (const workspace of targets) {
        try {
          await createWorkspaceLambdaClient(workspace.id).device.shareDeviceToWorkspace.mutate({
            deviceId: device.deviceId,
            visibility,
          });
          succeeded += 1;
        } catch (error) {
          // Server messages (e.g. PRECONDITION_FAILED when the device dropped
          // offline mid-flow) are user-facing — surface them verbatim.
          message.error(`${workspace.name}: ${(error as Error).message}`);
        }
      }
    } finally {
      setSharing(false);
      setCanDismissByClickOutside?.(true);
    }

    if (succeeded > 0) refreshDeviceList();
    // Keep the modal open on partial failure so the user can retry the rest.
    if (succeeded === targets.length) close();
  };

  return (
    <Flexbox gap={16} padding={'8px 20px 20px'}>
      <Text fontSize={12} type={'secondary'}>
        {tSetting('devices.share.modalDesc')}
      </Text>

      {workspaces.length === 0 ? (
        <Flexbox align={'center'} justify={'center'} paddingBlock={24}>
          <Text fontSize={12} type={'secondary'}>
            {tSetting('devices.share.empty')}
          </Text>
        </Flexbox>
      ) : (
        <Flexbox gap={2} style={{ maxHeight: '40vh', overflowY: 'auto' }}>
          {workspaces.map((workspace) => {
            const shared = sharedIds.has(workspace.id);
            const isViewer = workspace.role === 'viewer';
            const disabled = shared || isViewer || workspace.lockedOut;
            return (
              <Flexbox
                horizontal
                align={'center'}
                className={cx(styles.row, disabled && styles.rowDisabled)}
                gap={8}
                key={workspace.id}
                onClick={() => !disabled && toggle(workspace.id)}
              >
                <Checkbox checked={shared || selected.has(workspace.id)} disabled={disabled} />
                <Text ellipsis style={{ flex: 1, minWidth: 0 }}>
                  {workspace.name}
                </Text>
                {shared && <Tag size={'small'}>{tSetting('devices.share.alreadyShared')}</Tag>}
                {!shared && isViewer && (
                  <Text fontSize={12} type={'secondary'}>
                    {tSetting('devices.share.viewerHint')}
                  </Text>
                )}
              </Flexbox>
            );
          })}
        </Flexbox>
      )}

      <Flexbox gap={8}>
        <Text fontSize={12} type={'secondary'} weight={500}>
          {tSetting('devices.share.visibilityLabel')}
        </Text>
        <Segmented
          block
          value={visibility}
          options={[
            { label: tSetting('devices.share.visibility.private'), value: 'private' },
            { label: tSetting('devices.share.visibility.public'), value: 'public' },
          ]}
          onChange={(value) => setVisibility(value as DeviceVisibility)}
        />
      </Flexbox>

      <Flexbox horizontal gap={8} justify={'flex-end'}>
        <Button disabled={sharing} onClick={close}>
          {tSetting('devices.edit.cancel')}
        </Button>
        <Button
          disabled={selected.size === 0}
          loading={sharing}
          type={'primary'}
          onClick={handleShare}
        >
          {tSetting('devices.share.confirm')}
        </Button>
      </Flexbox>
    </Flexbox>
  );
});

ShareDeviceContent.displayName = 'ShareDeviceContent';

export const openShareDeviceModal = (device: DeviceListItem) =>
  createModal({
    content: <ShareDeviceContent device={device} />,
    footer: null,
    maskClosable: true,
    title: t('devices.share.modalTitle', { ns: 'setting' }),
    width: 'min(90%, 420px)',
  });
