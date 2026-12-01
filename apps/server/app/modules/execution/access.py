from app.modules.identity.domain import Permission
from app.modules.identity.service import Identity


def can_control_execution(identity: Identity, submitter_id: str) -> bool:
    return Permission.CREATE in identity.grants and (
        identity.user.id == submitter_id or Permission.MANAGE in identity.grants
    )
