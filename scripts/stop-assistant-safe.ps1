# Deliberately disabled until an admission fence and single-consumer cutover
# have been implemented and verified. Never stop or force-kill a live service.
'{"step":"ASSISTANT_STOP","status":"FAILED","error_code":"CUTOVER_FENCE_NOT_READY"}'
exit 1
