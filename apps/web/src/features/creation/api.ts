import { ApiError, apiFetch, apiPrefix, apiWrite } from '../../shared/api/client';
import { uploadMedia } from '../../shared/api/upload';
import type { components } from '../../shared/api/generated';
import type { Product } from '../products/api';

type Schema = components['schemas'];
export type Draft = Schema['CreationView'];
export type Parameters = Schema['ImageParameters'];
export type Capabilities = Schema['Capabilities'];
export type ImageModelOption = Schema['ImageModelOption'];
export type Issue = Schema['FieldIssue'];
export type Reference = Schema['ReferenceView'];
export type VideoParameters = Schema['VideoParameters'];
export type DraftEdits = { prompt: string; parameters: Parameters; video?: VideoParameters };
export type ReferenceUsage = Reference['usage'];
export const usageLabel: Record<NonNullable<ReferenceUsage>, string> = {
  product: '商品实拍',
  expression: '风格参考',
  composition: '构图参考',
  lighting: '光影参考',
  first_frame: '首帧',
  last_frame: '尾帧',
};
export const defaults: Parameters = {
  provider: 'ark',
  model: 'seedream-5.5',
  ratio: '1:1',
  resolution: '1K',
  count: 1,
};
export const defaultVideo: VideoParameters = {
  model: 'seedance-2.0',
  ratio: '16:9',
  resolution: '720p',
  duration: 5,
  count: 1,
};

export function imageModelLabel(model: Parameters['model']) {
  return model === defaults.model ? 'Seedream 5.5' : model;
}

export function loadCapabilities(signal: AbortSignal) {
  return apiFetch<Capabilities>('/creation-capabilities', { signal });
}
export async function listDrafts(
  task: string,
  signal: AbortSignal,
  entry: NonNullable<Draft['entry']> = 'quick',
) {
  const path = `/tasks/${task}/creations?entry=${entry}&primary=false`;
  const rows = await apiFetch<Draft[]>(path, { signal });
  if (entry !== 'batch') return rows;
  let page = rows;
  while (page.length === 100) {
    const cursor = encodeURIComponent(page[page.length - 1].id);
    page = await apiFetch<Draft[]>(`${path}&cursor=${cursor}`, { signal });
    rows.push(...page);
  }
  return rows;
}
export function createDraft(
  task: string,
  product_id: string,
  purpose: Draft['purpose'],
  token: string,
  primary = true,
  entry: NonNullable<Draft['entry']> = 'quick',
  position_id?: string,
) {
  return apiWrite<Draft>(`/tasks/${task}/creations`, token, {
    product_id,
    purpose,
    primary,
    entry,
    position_id,
  });
}
export function draftWrite(
  draft: Draft,
  token: string,
  suffix: string,
  body: object,
  method = 'POST',
) {
  return apiWrite<Draft>(
    `/creations/${draft.id}${suffix}`,
    token,
    { expected_version: draft.version, ...body },
    method,
  );
}
export function saveDraftInputs(draft: Draft, token: string, edits: DraftEdits) {
  return draftWrite(
    draft,
    token,
    '',
    {
      prompt: edits.prompt,
      ...(draft.purpose === 'video'
        ? { video_parameters: edits.video }
        : { parameters: edits.parameters }),
    },
    'PATCH',
  );
}
export function removeReference(draft: Draft, token: string, id: string) {
  return apiWrite<Draft>(
    `/creations/${draft.id}/references/${id}?expected_version=${draft.version}`,
    token,
    undefined,
    'DELETE',
  );
}
export function addProductPhotoReference(
  draft: Draft,
  token: string,
  photo: Product['photos'][number],
) {
  return draftWrite(draft, token, '/references', {
    kind: 'upload',
    usage: 'product',
    source_id: photo.file_id,
    file_version: photo.version,
  });
}
export function referencePreview(draft: Draft, ref: Reference) {
  return `${apiPrefix}/creations/${encodeURIComponent(draft.id)}/references/${encodeURIComponent(ref.id)}/preview`;
}
export async function uploadReference(draft: Draft, token: string, file: File) {
  const source_id = await uploadMedia(file, token);
  return draftWrite(draft, token, '/references', { kind: 'upload', source_id });
}
export function checkDraft(draft: Draft, signal?: AbortSignal) {
  return apiFetch<Schema['Readiness']>(`/creations/${draft.id}/readiness`, { signal });
}
export function loadSnapshot(draft: Draft) {
  return apiFetch<Schema['InputSnapshot']>(`/creations/${draft.id}/input-snapshot`);
}

const messages: Record<string, string> = {
  last_admin: '至少保留一名有效的运营主管。',
  invalid_successor: '请选择一名有效且有制作权限的账号接手。',
  invalid_role: '请选择运营主管或普通运营。',
  self_review_unavailable: '仅可审核其他人制作的素材。',
  invalid_delivery_requirement: '请核对商品、模块名称和规格。',
  position_unavailable: '该交付位置已变化，请刷新后重新选择。',
  position_already_reserved: '此位置已采用版本或存在制作预留。',
  delivery_spec_mismatch: '生成规格与交付位置不一致。',
  delivery_version_changed: '当前交付版本已变化，请重新选择并确认。',
  delivery_replacement_confirmation_required: '此位置已有交付版本，请确认更换后重试。',
  batch_item_submitted: '此项已提交，可在清单中查看进度。',
  batch_item_running: '此项仍在生成中，完成后可编辑并重新生成。',
  batch_item_prompt_unchanged: '请先修改提示词或参考图，再重新生成。',
  batch_item_not_submitted: '该项尚无生成记录。',
  import_file_type: '请选择 Markdown（.md）或 Word（.docx）文档。',
  import_file_too_large: '文档超过 5 MB，请拆分后重新上传。',
  import_file_invalid: '文档无法读取，请重新保存为 UTF-8 Markdown 或 Word（.docx）。',
  import_no_items: '未识别到提示词，请检查编号列表、标题下的 text 代码块或单图提示词专家文档的格式。',
  import_document_item_limit: '一份文档最多识别 1,000 条提示词，请拆分后导入。',
  import_prompt_empty: '请补写提示词或取消勾选空条目。',
  import_prompt_too_long: '每条提示词最多 6,000 字符，请缩短后重试。',
  import_binding_duplicate: '同一参考编号只能选择一张图。',
  import_reference_missing: '请补齐文档中的编号参考图。',
  paid_calls_paused: '当前环境已暂停付费模型调用，请联系管理员恢复生成。',
  budget_not_configured: 'Studio 尚未配置调用额度，请联系管理员。',
  budget_unavailable: 'Studio 可用调用额度不足，请联系管理员。',
  assistance_model_not_configured: '提示词辅助模型尚未配置，请联系管理员。原提示词已保留。',
  video_provider_not_configured: '尚未配置 Seedance API Key，请联系管理员。',
  audio_provider_not_configured: '所选音频模型尚未配置 API Key，请联系管理员。',
  text_provider_not_configured: '尚未配置方舟 API Key，请联系管理员。',
  text_generation_failed: '模型未返回可用回答，请重试。',
  text_generation_timeout: '等待模型回答超时，请重试。',
  canvas_text_hidden: '该文本节点已移除，请在画布中恢复后重试。',
  audio_run_active: '此节点有一条音频正在处理。',
  audio_prompt_required: '请填写提示词和完整台词。',
  audio_prompt_too_long: 'Seed Audio 1.0 的提示词最多为 3,000 字符。',
  audio_action_unavailable: '这条音频的状态已变化，请更新画布后再操作。',
  video_budget_not_configured: '尚未配置视频生成额度，请联系管理员。',
  video_budget_unavailable: '可用视频生成额度不足，请联系管理员。',
  video_execution_in_progress: '此草稿已有视频正在生成。',
  video_frame_combination_unsupported:
    '可单独指定首帧，或同时指定首尾帧。指定首尾帧时请移除其他参考素材。',
  video_reference_limit: '参考素材的数量或体积超出当前模型和存储配置的上限。',
  video_reference_duration: '参考视频时长超出当前模型允许范围。',
  video_reference_dimensions: '参考素材的尺寸或宽高比不受支持。',
  video_model_unavailable: '当前 Seedance 模型尚未启用。',
  video_duration_unsupported: '当前 Seedance 模型不支持所选时长。',
  video_frame_ratio_required: 'Seedance 2.5 的首帧和首尾帧模式须选择自适应比例。',
  video_annotation_out_of_range: '标注起止时间须在视频时长内，且结束时间大于开始时间。',
  video_reference_storage_not_configured: '参考视频需要方舟可访问的 HTTPS 素材地址，请联系管理员。',
  review_unavailable: '该版本已处理或未就绪，无法审核。',
  task_review_changed: '送审轮次已更新，请刷新后重试。',
  task_review_pending: '本轮正在审核，审核结束后可调整交付清单。',
  task_review_incomplete: '请为每个交付位置选择一个不同的版本。',
  task_review_invalid_selection: '选中的版本已失效或不符合交付要求，请重新选版。',
  task_review_required: '全部交付位置通过审核后可下载。',
  task_review_unchanged: '当前交付版本已通过审核。',
  task_review_manages_delivery: '请在「本次交付」更换送审版本。',
  source_review_required: '商品来源已变化，请重新核对。',
  reason_required: '请填写驳回原因。',
  template_disabled: '模板已停用，请重新选择模板或取消应用。',
  template_incompatible: '模板与当前商品品类或用途不匹配。',
  case_prompt_unavailable: '案例授权或发布状态已变化，请重新打开精选案例。',
  case_prompt_invalid: '可复用的正文需要附带案例，并须移除私有素材引用标签。',
  quick_tool_model_not_configured: '快捷工具尚未配置方舟 API Key，请联系管理员。',
  quick_tool_media_unsupported: '该工具不支持此素材格式，请更换素材。',
  quick_tool_image_too_large: '工具输入图片上限为 10 MB。',
  quick_tool_video_too_large: '视频反推支持 45 MB 以内的 MP4。',
  quick_tool_video_duration: '编辑的参考视频和音频需各为 2–15 秒，同类型素材合计最多 15 秒。',
  quick_tool_request_changed: '本次操作的素材或设置已变化，请重新开始。',
  quick_tool_processing_failed: '模型未返回可用结果，请核对素材及要求后重试。',
  quick_tool_poll_failed: '暂时无法读取处理进度，请重试读取。',
  quick_tool_status_unknown: '无法确认上一项处理结果，请检查素材后再试。',
  quick_tool_preview_unavailable: '处理结果暂不可用，请重试。',
  case_not_licensed: '案例尚未授权生产。',
  case_incompatible: '案例的品类或媒体类型不匹配。',
  reference_not_ready: '文件尚未就绪或不可用。',
  reference_version_invalid: '来源或授权版本已变化，请重新选择参考。',
  reference_other_sku: '该实拍属于其他 SKU。',
  reference_duplicate: '该文件已被引用。',
  reference_limit: '输入图片合计不能超过 10 张。',
  public_reference_limit: '公共设置最多保存 20 张参考图。',
  reference_cycle: '该连接会形成循环依赖。',
  reference_result_required: '请选择已批准的结果版本作为参考。',
  reference_usage_unsupported: '当前来源不支持所选用途。',
  reference_usage_duplicate: '首帧或尾帧只能使用一个参考。',
  reference_label_dangling: '提示词含已移除的引用标签，请删除或重新插入。',
  canvas_node_unknown: '画布中的某个素材已不可用。',
  canvas_creation_has_executions: '此节点已有生成记录，无法删除。',
  result_under_review: '作品已送审，暂不可删除。',
  result_adopted: '请先解除交付采用，再删除作品。',
  result_delete_unavailable: '当前状态无法删除此结果。',
  result_restore_expired: '已超过撤销时限。',
  reference_media_unsupported: '参考需为 10 MB 以内的 JPG、PNG 或 WebP。',
  model_unsupported: '当前模型不可用。',
  ratio_unsupported: '当前模型不支持该比例。',
  resolution_unsupported: '当前模型不支持此比例和清晰度组合。',
  quality_unsupported: '当前模型不支持该质量档位。',
  output_count_unsupported: '输出张数超出当前规格或参考图数量限制。',
  prompt_required: '请填写提示词。',
  product_inputs_incomplete: '请补齐该 SKU 的对应商品资料。',
  version_conflict: '此记录已更新。请先复制当前编辑内容，再重新打开。',
  draft_incompatible: '请选择同用途的快捷或画布草稿。',
};
export function issueText(issue: Issue, includeField = true) {
  const message = messages[issue.code] ?? '请核对该字段。';
  return includeField ? `${issue.field} · ${message}` : message;
}
export function actionError(error: unknown) {
  if (error instanceof ApiError && error.code)
    return error.field
      ? issueText({ field: error.field, code: error.code })
      : (messages[error.code] ?? '操作未完成，请核对资料后重试。');
  return error instanceof Error && !(error instanceof ApiError)
    ? error.message
    : '操作未完成，请重试。';
}
