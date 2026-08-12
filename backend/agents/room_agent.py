class RoomAgent:

    def is_valid(self, room, subject, block, subject_dept):

        if not any(tag in room.room_tag for tag in subject.room_tags):
            return False

        if room.capacity < block.students:
            return False

        if room.dept_code != subject_dept:
            if not room.cross_dept_allowed or not subject.allow_cross_dept:
                return False

        return True