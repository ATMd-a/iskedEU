class RoomAgent:

    def is_valid(self, room, subject, block, subject_dept):

        # only enforce room_tag match if the subject requires one
        if subject.room_tags and not any(tag in room.room_tag for tag in subject.room_tags):
            return False

        if room.capacity < block.students:
            return False

        if room.dept_code != subject_dept:
            if not room.cross_dept_allowed or not subject.allow_cross_dept:
                return False

        # room-side subject whitelist, if the room has one
        if room.authorized_subjects and subject.code not in room.authorized_subjects:
            return False

        return True