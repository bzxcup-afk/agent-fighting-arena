"""一次构建内的全局状态。reset() 时清零。"""
STATE = {'parts': 0, 'default_body': False, 'body': None, 'rest_pose': 'arms-down', 'profile': 'standard'}


def reset_state():
    STATE['parts'] = 0
    STATE['default_body'] = False
    STATE['body'] = None
    STATE['rest_pose'] = 'arms-down'
    STATE['profile'] = 'standard'
