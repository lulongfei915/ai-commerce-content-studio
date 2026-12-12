import re
from uuid import UUID, uuid5

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.sql.elements import ColumnElement

from app.modules.products.facts import SPECIFICATION, missing_inputs
from app.modules.products.models import Product, ProductFact
from app.modules.products.schemas import ProductPhoto
from app.modules.products.service import get_fact, get_product, require_generation_inputs
from app.modules.tasks.models import Task, TaskProduct
from app.modules.tasks.service import get_task
from app.modules.templates.service import find_template, version_content
from app.shared.config import Settings
from app.shared.studio_errors import FieldIssue, reject

from .batch_domain import override
from .capabilities import ImageParameters, validate_parameters
from .models import Creation
from .prompt_documents import image_mentions
from .references import resolve_reference, validate_references
from .schemas import ApplyTemplate, CreationView, InputSnapshot, ReferenceInput, ReferenceView

REFERENCE_TAG = re.compile(r"\[\[ref:([^\]\r\n]+)\]\]")
FACT_TOKEN = re.compile(r"\{\{(商品事实|确认规格|确认卖点)\}\}")
SPEC_FIELD = {
    "apparel": "size", "beauty": "capacity", "home": "dimensions", "digital": "dimensions",
}
_QUICK_SLOT_NAMESPACE = UUID("d8c3643f-e80d-4144-9602-049b684fcda3")


def uses_explicit_image_references(entry: str | None, purpose: str) -> bool:
    return entry in (None, "quick", "canvas", "batch") and purpose in ("main", "detail")


def uses_explicit_references(entry: str | None, purpose: str) -> bool:
    return uses_explicit_image_references(entry, purpose) or purpose == "video"


def personal_quick_slot(user: str, key: str = "primary") -> str:
    return str(uuid5(_QUICK_SLOT_NAMESPACE, f"{user}/{key}"))


def visible_draft(user: str) -> ColumnElement[bool]:
    return Creation.entry.in_(("canvas", "batch")) | (Creation.owner_id == user)


def get_creation(
    db: Session, tenant: str, identifier: str, *, user: str | None, lock: bool = False
) -> Creation:
    query = select(Creation).where(
        Creation.tenant_id == tenant, Creation.id == identifier, Creation.discarded.is_(False)
    )
    if user is not None:
        query = query.where(visible_draft(user))
    if lock:
        scope = db.scalar(query.with_only_columns(Creation.task_id))
        if scope is None:
            raise HTTPException(404, "creation_not_found")
        get_task(db, tenant, scope, lock=True)
        query = query.with_for_update().execution_options(populate_existing=True)
    else:
        query = query.join(Task, Task.id == Creation.task_id).where(
            Task.tenant_id == tenant, Task.status != "deleted",
        )
    item = db.scalar(query)
    if item is None:
        raise HTTPException(404, "creation_not_found")
    return item


def member_product(db: Session, tenant: str, task: str, product: str) -> Product:
    member = db.scalar(
        select(TaskProduct.id).where(
            TaskProduct.tenant_id == tenant,
            TaskProduct.task_id == task,
            TaskProduct.product_id == product,
        )
    )
    if member is None:
        raise HTTPException(404, "task_product_not_found")
    return get_product(db, tenant, product)


def view(item: Creation) -> CreationView:
    draft = CreationView.model_validate(item, from_attributes=True)
    if item.entry == "batch" and item.purpose != "video":
        draft.parameters.count = 1
    if draft.batch_import and item.batch_import:
        draft.batch_import.missing_images = image_mentions(item.prompt)
        draft.batch_import.bound_images = [
            int(number) for number, ref_id in item.batch_import.get("bindings", {}).items()
            if f"[[ref:{ref_id}]]" in item.prompt
        ]
    if draft.slot in {"quick-primary", "canvas-primary", "batch-primary"} or (
        item.owner_id and draft.slot == personal_quick_slot(item.owner_id)
    ):
        draft.slot = "primary"
    return draft


def unbind_import_images(item: Creation, reference_id: str | None = None) -> None:
    if not item.batch_import:
        return
    remaining = {}
    for number, identifier in item.batch_import.get("bindings", {}).items():
        if reference_id is None or identifier == reference_id:
            item.prompt = item.prompt.replace(f"[[ref:{identifier}]]", f"@图{number}")
        else:
            remaining[number] = identifier
    item.batch_import = {**item.batch_import, "bindings": remaining}


def save(
    db: Session,
    item: Creation,
    product: Product,
    references: list[ReferenceView],
    parameters: ImageParameters,
    *,
    validate_sources: bool = True,
) -> CreationView:
    files = {ref.file_id for ref in references}
    if not uses_explicit_references(item.entry, item.purpose):
        fact = get_fact(db, product, product.fact_version)
        files.update(str(photo["file_id"]) for photo in fact.photos)
    if validate_sources:
        validate_references(db, product, references, item)
    if item.entry == "batch" and item.purpose != "video":
        parameters = parameters.model_copy(update={"count": 1})
    if item.purpose != "video":
        validate_parameters(parameters, len(files))
    rows = [ref.model_dump() for ref in references]
    if rows != item.references:
        override(item, "references")
    item.references = rows
    item.parameters = parameters.model_dump()
    item.version += 1
    db.commit()
    return view(item)


def apply_template(
    db: Session, item: Creation, product: Product, data: ApplyTemplate
) -> CreationView:
    template = find_template(db, item.tenant_id, data.template_id)
    if not template.enabled:
        reject("template_id", "template_disabled")
    content = version_content(db, template, data.template_version)
    if content.category != product.category or content.purpose != item.purpose:
        reject("template_id", "template_incompatible")
    refs = [ref for ref in view(item).references if ref.origin == "independent"]
    for index, case_id in enumerate(content.case_ids):
        ref = resolve_reference(
            db,
            product,
            ReferenceInput(kind="case", source_id=case_id),
            f"case_ids.{index}",
            item.purpose,
            "template",
        )
        if all(item.file_id != ref.file_id for item in refs):
            refs.append(ref)
    item.template_id, item.template_version = template.id, data.template_version
    if content.purpose == "video" and content.video_parameters:
        item.video_parameters = content.video_parameters.model_dump()
        override(item, *item.video_parameters)
    if data.prompt_action == "replace":
        override(item, "prompt")
        item.prompt = render_template_prompt(db, product, content.prompt)
    override(item, *content.parameters.model_dump())
    return save(db, item, product, refs, content.parameters)


def render_template_prompt(
    db: Session, product: Product, prompt: str, *, keep_fact_slots: bool = False,
) -> str:
    facts = {} if keep_fact_slots else get_fact(db, product, product.fact_version).facts
    values = {
        "商品名称": product.name,
        "SKU": product.sku,
        "商品事实": "、".join(str(f["value"]) for f in facts.values()) or "已确认的商品外观",
    }
    if keep_fact_slots:
        values["商品事实"] = "{{商品事实}}"
    return re.sub(r"\{\{(商品名称|SKU|商品事实)\}\}", lambda match: values[match[1]], prompt)


def replace_fact_slots(product: Product, fact: ProductFact, draft: CreationView) -> str:
    facts = fact.facts
    keys = set(facts)
    spec = SPECIFICATION if SPECIFICATION in keys else SPEC_FIELD[product.category]
    issues = {
        "商品事实": missing_inputs(product.category, keys, True, draft.purpose),
        "确认规格": [] if spec in keys else [spec],
        "确认卖点": [] if "selling_point" in keys else ["selling_point"],
    }
    required = set(FACT_TOKEN.findall(draft.prompt))
    missing = list(dict.fromkeys(field for token in sorted(required) for field in issues[token]))
    if missing:
        raise HTTPException(422, {"code": "product_inputs_incomplete", "fields": missing})
    values = {
        "商品事实": "、".join(str(entry["value"]) for entry in facts.values()),
        "确认规格": str(facts.get(spec, {}).get("value", "")),
        "确认卖点": str(facts.get("selling_point", {}).get("value", "")),
    }
    return FACT_TOKEN.sub(lambda match: values[match[1]], draft.prompt)


def template_check(db: Session, item: Creation) -> None:
    if (
        item.template_id is not None
        and not find_template(db, item.tenant_id, item.template_id).enabled
    ):
        reject("template_id", "template_disabled")


def reuse_configuration(db: Session, target: Creation, source: Creation) -> CreationView:
    if target.entry != "batch" or target.purpose != source.purpose:
        reject("source_id", "draft_incompatible")
    product = member_product(db, target.tenant_id, target.task_id, target.product_id)
    template_check(db, source)
    if source.template_id is not None and source.template_version is not None:
        template = find_template(db, target.tenant_id, source.template_id)
        content = version_content(db, template, source.template_version)
        if content.category != product.category:
            reject("template_id", "template_incompatible")
    draft = view(source)
    references: list[ReferenceView] = []
    labels: dict[str, str] = {}
    for index, ref in enumerate(draft.references):
        field = f"references.{index}"
        copied = resolve_reference(
            db, product, ref, field, target.purpose, ref.origin, draft=target
        )
        if (ref.source_version, ref.file_id, ref.file_version) != (
            copied.source_version,
            copied.file_id,
            copied.file_version,
        ):
            reject(field, "reference_version_invalid")
        labels[ref.id] = copied.id
        references.append(copied)
    if set(REFERENCE_TAG.findall(draft.prompt)) - labels.keys():
        reject("prompt", "reference_label_dangling")
    target.prompt = REFERENCE_TAG.sub(lambda match: f"[[ref:{labels[match[1]]}]]", draft.prompt)
    target.video_parameters = source.video_parameters
    target.template_id, target.template_version = source.template_id, source.template_version
    override(target, "prompt", *draft.parameters.model_dump(), *(target.video_parameters or {}))
    return save(db, target, product, references, draft.parameters)


def build_input_snapshot(
    db: Session, item: Creation, *, settings: Settings | None = None
) -> InputSnapshot:
    template_check(db, item)
    draft = view(item)
    product = get_product(db, item.tenant_id, item.product_id)
    if not draft.prompt.strip():
        reject("prompt", "prompt_required")
    if draft.batch_import and draft.batch_import.missing_images:
        reject("references", "import_reference_missing")
    if set(REFERENCE_TAG.findall(draft.prompt)) - {ref.id for ref in draft.references}:
        reject("prompt", "reference_label_dangling")
    if item.entry == "quick" and FACT_TOKEN.search(draft.prompt):
        fact = get_fact(db, product, product.fact_version)
        draft.prompt = replace_fact_slots(product, fact, draft)
    if uses_explicit_references(item.entry, item.purpose):
        photos = [
            ProductPhoto(file_id=ref.file_id, version=ref.file_version)
            for ref in draft.references
            if ref.usage == "product"
        ]
    else:
        photos = require_generation_inputs(db, product, draft.purpose)
    validate_references(db, product, draft.references, item)
    files = {photo.file_id for photo in photos} | {ref.file_id for ref in draft.references}
    if item.purpose != "video":
        validate_parameters(draft.parameters, len(files), settings=settings)
    return InputSnapshot(
        draft=draft,
        product_fact_version=product.fact_version,
        product_photos=photos,
        references=draft.references,
    )


def require_ready(db: Session, item: Creation) -> CreationView:
    """Shared submission guard for execution services."""
    return build_input_snapshot(db, item).draft


def readiness(db: Session, item: Creation) -> list[FieldIssue]:
    try:
        require_ready(db, item)
    except HTTPException as exc:
        if isinstance(exc.detail, dict):
            if "fields" in exc.detail:
                return [
                    FieldIssue(field=f"product.{field}", code=exc.detail["code"])
                    for field in exc.detail["fields"]
                ]
            if "field" in exc.detail:
                return [FieldIssue.model_validate(exc.detail)]
        raise
    return []
