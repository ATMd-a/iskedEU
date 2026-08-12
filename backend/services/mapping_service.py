# services/mapping_service.py

faculty_specialization_map = {}


def set_mapping(data: dict):
    global faculty_specialization_map
    faculty_specialization_map = data


def get_mapping():
    return faculty_specialization_map