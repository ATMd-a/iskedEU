class RoomAgent:

    def is_valid(self, room, subject, block, subject_dept):

        # A subject with no room_tags has no special requirement and can
        # use any room -- only enforce overlap when the subject actually
        # asks for one (matches CSP.validate_room_time()'s semantics).
        if subject.room_tags and not any(tag in room.room_tag for tag in subject.room_tags):
            return False

        if room.capacity < block.students:
            return False

        if room.dept_code != subject_dept:
            if not room.cross_dept_allowed or not subject.allow_cross_dept:
                return False

        # A shared-use room can restrict itself to only certain subject
        # codes regardless of room_tags overlap (e.g. a gym reserved for
        # PE/NROTC/NSTP even though it also happens to match other tags).
        if room.authorized_subjects and subject.code not in room.authorized_subjects:
            return False

        return True