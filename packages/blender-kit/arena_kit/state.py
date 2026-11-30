"""一次构建内的全局状态。reset() 时清零。"""
STATE = {'parts': 0, 'default_body': False, 'body': None}


def reset_state():
    STATE['parts'] = 0
    STATE['default_body'] = False
    STATE['body'] = None
