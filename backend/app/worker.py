"""Route material object notifications to the matching pipeline placeholder."""

from urllib.parse import unquote_plus

PIPELINES = {
    "lecture": "lecture",
    "exercise": "exercises-and-solutions",
    "exam": "exam",
}


def handler(event: dict, context: object) -> dict:
    """Log the selected pipeline without claiming or completing queued jobs."""
    if "Records" not in event:
        return {"status": "not_implemented", "pipeline": PIPELINES[event.get("material_type", "lecture")]}

    routed = []
    for record in event["Records"]:
        parts = unquote_plus(record["s3"]["object"]["key"]).split("/")
        if len(parts) == 4 and parts[0] == "materials" and parts[2] in PIPELINES:
            pipeline = PIPELINES[parts[2]]
            print(f"Material pipeline selected: {pipeline}")
            routed.append(pipeline)
    return {"status": "not_implemented", "pipelines": routed}
